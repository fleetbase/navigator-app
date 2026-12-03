#!/usr/bin/env node
/**
 * App Store Connect helpers for store releases (no dependencies; Node 18+).
 *
 * Credentials come from the environment:
 *   ASC_KEY_ID, ASC_ISSUER_ID and either ASC_KEY_P8 (the .p8 contents) or ASC_KEY_PATH.
 *
 *   node scripts/release/asc.mjs next-build <bundle id> <version>
 *       Prints one past the highest build number uploaded for that version (1 for a new version).
 *   node scripts/release/asc.mjs profiles <cert serial> <out dir> <bundle id>...
 *       Makes sure each bundle id is registered and has an active App Store profile signed by the
 *       distribution certificate with that serial, writes <out dir>/<bundle id>.mobileprovision
 *       and prints "<bundle id>=<profile uuid>" per line.
 *   node scripts/release/asc.mjs distribute <bundle id> <version> <build> <beta group> [minutes]
 *       Waits for the build to finish processing, then adds it to the TestFlight group.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const keyId = process.env.ASC_KEY_ID;
const issuer = process.env.ASC_ISSUER_ID;
const p8 = process.env.ASC_KEY_P8 || (process.env.ASC_KEY_PATH && fs.readFileSync(process.env.ASC_KEY_PATH, 'utf8'));
if (!keyId || !issuer || !p8) {
    console.error('Set ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_P8 (or ASC_KEY_PATH).');
    process.exit(2);
}

function token() {
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const unsigned = `${b64({ alg: 'ES256', kid: keyId, typ: 'JWT' })}.${b64({ iss: issuer, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' })}`;
    const sig = crypto.sign('sha256', Buffer.from(unsigned), { key: p8, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    return `${unsigned}.${sig}`;
}

async function api(method, p, body) {
    const res = await fetch(`https://api.appstoreconnect.apple.com/v1/${p}`, {
        method,
        headers: { Authorization: `Bearer ${token()}`, 'content-type': 'application/json' },
        body: body && JSON.stringify(body),
    });
    const text = await res.text();
    const json = text ? JSON.parse(text) : {};
    if (!res.ok) throw new Error(`${method} ${p}: ${res.status} ${JSON.stringify(json.errors?.map((e) => e.detail || e.title))}`);
    return json;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const normSerial = (s) => String(s).replace(/^0+/, '').toUpperCase();

async function appId(bundle) {
    const apps = await api('GET', `apps?filter[bundleId]=${encodeURIComponent(bundle)}`);
    const app = apps.data.find((a) => a.attributes.bundleId === bundle);
    if (!app) throw new Error(`No App Store Connect app for ${bundle}`);
    return app.id;
}

async function nextBuild(bundle, version) {
    const id = await appId(bundle);
    const builds = await api('GET', `builds?filter[app]=${id}&filter[preReleaseVersion.version]=${encodeURIComponent(version)}&limit=200&fields[builds]=version`);
    const highest = builds.data.reduce((max, b) => Math.max(max, parseInt(b.attributes.version, 10) || 0), 0);
    console.log(highest + 1);
}

async function bundleIdFor(identifier) {
    const res = await api('GET', `bundleIds?filter[identifier]=${encodeURIComponent(identifier)}`);
    const found = res.data.find((b) => b.attributes.identifier === identifier);
    if (found) return found.id;
    const created = await api('POST', 'bundleIds', { data: { type: 'bundleIds', attributes: { identifier, name: identifier.replace(/\./g, ' '), platform: 'IOS' } } });
    console.error(`registered bundle id ${identifier}`);
    return created.data.id;
}

async function profiles(serial, outDir, identifiers) {
    const certs = await api('GET', 'certificates?filter[certificateType]=DISTRIBUTION,IOS_DISTRIBUTION&limit=200');
    const cert = certs.data.find((c) => normSerial(c.attributes.serialNumber) === normSerial(serial));
    if (!cert) throw new Error(`No distribution certificate with serial ${serial} on this team`);
    fs.mkdirSync(outDir, { recursive: true });
    for (const identifier of identifiers) {
        const bundleId = await bundleIdFor(identifier);
        const existing = await api('GET', `bundleIds/${bundleId}/profiles?limit=200`);
        let profile = null;
        for (const p of existing.data) {
            const a = p.attributes;
            if (a.profileType !== 'IOS_APP_STORE' || a.profileState !== 'ACTIVE') continue;
            if (new Date(a.expirationDate) < new Date(Date.now() + 7 * 864e5)) continue;
            const pc = await api('GET', `profiles/${p.id}/certificates`);
            if (pc.data.some((c) => c.id === cert.id)) {
                profile = p;
                break;
            }
        }
        if (!profile) {
            const stamp = new Date().toISOString().slice(0, 10);
            const created = await api('POST', 'profiles', {
                data: {
                    type: 'profiles',
                    attributes: { name: `${identifier} AppStore ${stamp}`, profileType: 'IOS_APP_STORE' },
                    relationships: { bundleId: { data: { type: 'bundleIds', id: bundleId } }, certificates: { data: [{ type: 'certificates', id: cert.id }] } },
                },
            });
            profile = created.data;
            console.error(`created profile ${profile.attributes.name}`);
        }
        fs.writeFileSync(path.join(outDir, `${identifier}.mobileprovision`), Buffer.from(profile.attributes.profileContent, 'base64'));
        console.log(`${identifier}=${profile.attributes.uuid}`);
    }
}

async function distribute(bundle, version, build, groupName, minutes = 45) {
    const id = await appId(bundle);
    const deadline = Date.now() + minutes * 60e3;
    let found = null;
    while (Date.now() < deadline) {
        const res = await api('GET', `builds?filter[app]=${id}&filter[preReleaseVersion.version]=${encodeURIComponent(version)}&filter[version]=${encodeURIComponent(build)}`);
        found = res.data[0];
        const state = found?.attributes.processingState ?? 'NOT YET LISTED';
        console.error(`${version} (${build}): ${state}`);
        if (state === 'VALID') break;
        if (state === 'FAILED' || state === 'INVALID') throw new Error(`Build ${version} (${build}) is ${state}`);
        await sleep(60e3);
    }
    if (found?.attributes.processingState !== 'VALID') throw new Error(`Build ${version} (${build}) did not finish processing in ${minutes} minutes`);
    const groups = await api('GET', `betaGroups?filter[app]=${id}&limit=200`);
    const group = groups.data.find((g) => g.attributes.name === groupName);
    if (!group) throw new Error(`No TestFlight group named "${groupName}" (have: ${groups.data.map((g) => g.attributes.name).join(', ')})`);
    if (group.attributes.hasAccessToAllBuilds) {
        console.log(`${version} (${build}) is processed; "${groupName}" gets every build already`);
        return;
    }
    try {
        await api('POST', `betaGroups/${group.id}/relationships/builds`, { data: [{ type: 'builds', id: found.id }] });
    } catch (e) {
        if (!/ 409 /.test(e.message)) throw e;
    }
    console.log(`${version} (${build}) is in TestFlight group "${groupName}"`);
}

const [cmd, ...args] = process.argv.slice(2);
try {
    if (cmd === 'next-build') await nextBuild(args[0], args[1]);
    else if (cmd === 'profiles') await profiles(args[0], args[1], args.slice(2));
    else if (cmd === 'distribute') await distribute(args[0], args[1], args[2], args[3], args[4] ? Number(args[4]) : undefined);
    else {
        console.error('usage: asc.mjs next-build|profiles|distribute …');
        process.exit(2);
    }
} catch (e) {
    console.error(e.message);
    process.exit(1);
}
