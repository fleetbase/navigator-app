#!/usr/bin/env node
/**
 * Google Play helpers for store releases (no dependencies; Node 18+).
 *
 * Credentials: PLAY_SERVICE_ACCOUNT_JSON (the key's JSON) or PLAY_SERVICE_ACCOUNT_PATH.
 *
 *   node scripts/release/play.mjs next-code <package> [at least]
 *       Prints one past the highest version code on any track (or [at least], if higher).
 *   node scripts/release/play.mjs upload <package> <aab> <track> <release name>
 *       Uploads the bundle and releases it on the track (completed).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';

const raw = process.env.PLAY_SERVICE_ACCOUNT_JSON || (process.env.PLAY_SERVICE_ACCOUNT_PATH && fs.readFileSync(process.env.PLAY_SERVICE_ACCOUNT_PATH, 'utf8'));
if (!raw) {
    console.error('Set PLAY_SERVICE_ACCOUNT_JSON (or PLAY_SERVICE_ACCOUNT_PATH).');
    process.exit(2);
}
const sa = JSON.parse(raw);

async function accessToken() {
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
    const jwt = `${unsigned}.${crypto.sign('sha256', Buffer.from(unsigned), sa.private_key).toString('base64url')}`;
    const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
    });
    const json = await res.json();
    if (!json.access_token) throw new Error(`Google token: ${json.error_description || json.error}`);
    return json.access_token;
}

let auth;
async function call(method, url, { body, json, contentType } = {}) {
    auth ??= await accessToken();
    const headers = { Authorization: `Bearer ${auth}` };
    if (json !== undefined) headers['content-type'] = 'application/json';
    if (contentType) headers['content-type'] = contentType;
    const res = await fetch(url, { method, headers, body: json !== undefined ? JSON.stringify(json) : body });
    const text = await res.text();
    const out = text ? JSON.parse(text) : {};
    if (!res.ok) throw new Error(`${method} ${url.replace(/\?.*/, '')}: ${res.status} ${out.error?.message ?? text}`);
    return out;
}

const api = (pkg) => `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${pkg}`;
const upload = (pkg) => `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${pkg}`;

async function nextCode(pkg, atLeast = 1) {
    const edit = await call('POST', `${api(pkg)}/edits`, { json: {} });
    try {
        const tracks = await call('GET', `${api(pkg)}/edits/${edit.id}/tracks`);
        const bundles = await call('GET', `${api(pkg)}/edits/${edit.id}/bundles`);
        const codes = [
            ...(tracks.tracks ?? []).flatMap((t) => (t.releases ?? []).flatMap((r) => r.versionCodes ?? [])),
            ...(bundles.bundles ?? []).map((b) => b.versionCode),
        ].map(Number);
        console.log(Math.max(Number(atLeast) || 1, ...codes.map((c) => c + 1)));
    } finally {
        await call('DELETE', `${api(pkg)}/edits/${edit.id}`).catch(() => {});
    }
}

async function release(pkg, aab, track, name) {
    const edit = await call('POST', `${api(pkg)}/edits`, { json: {} });
    try {
        const bundle = await call('POST', `${upload(pkg)}/edits/${edit.id}/bundles?uploadType=media`, { body: fs.readFileSync(aab), contentType: 'application/octet-stream' });
        console.error(`uploaded version code ${bundle.versionCode}`);
        await call('PUT', `${api(pkg)}/edits/${edit.id}/tracks/${track}`, {
            json: { track, releases: [{ name, versionCodes: [String(bundle.versionCode)], status: 'completed' }] },
        });
        await call('POST', `${api(pkg)}/edits/${edit.id}:commit`);
        console.log(`${name} (${bundle.versionCode}) released on the ${track} track`);
    } catch (e) {
        await call('DELETE', `${api(pkg)}/edits/${edit.id}`).catch(() => {});
        throw e;
    }
}

const [cmd, ...args] = process.argv.slice(2);
try {
    if (cmd === 'next-code') await nextCode(args[0], args[1]);
    else if (cmd === 'upload') await release(args[0], args[1], args[2], args[3]);
    else {
        console.error('usage: play.mjs next-code|upload …');
        process.exit(2);
    }
} catch (e) {
    console.error(e.message);
    process.exit(1);
}
