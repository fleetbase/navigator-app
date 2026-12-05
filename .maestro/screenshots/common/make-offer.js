// A new ad-hoc job near the second driver, made and dispatched through the API with the app's
// key. Fleet-Ops offers it to the nearest available driver (her) with a countdown. A new job each
// time, so a retry has a fresh countdown.
var readyStatus = null;
var headers = { Authorization: 'Bearer ' + API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' };

// Fleet-Ops offers a job only to a driver who is online, available and near the pickup. Several
// devices sign in as her during a capture, and one of them may have left her otherwise, so set
// her that way first (where this flow put the phone).
if (OFFER_DRIVER_ID) {
    var ready = http.put(API_URL + '/v1/drivers/' + OFFER_DRIVER_ID, {
        headers: headers,
        body: JSON.stringify({ online: true, status: 'available', current_status: 'available', latitude: Number(LATITUDE), longitude: Number(LONGITUDE) }),
    });
    readyStatus = ready.status;
}
var response = http.post(API_URL + '/v1/orders', {
    headers: headers,
    body: JSON.stringify({
        type: 'transport',
        adhoc: true,
        dispatch: true,
        pickup: INCOMING_PICKUP,
        dropoff: INCOMING_DROPOFF,
        notes: 'Two cartons of stationery for the front desk.',
    }),
});
if (response.status >= 300) {
    throw new Error('Making the offer failed: HTTP ' + response.status + ' ' + String(response.body).slice(0, 300));
}
var id = json(response.body).id;
output.incoming = id;
console.log('Made ' + id);

// Fleet-Ops offers it from its queue, a moment later. Wait (up to 45 seconds) until it is listed
// for her with the query the app makes, so the app finds it when it opens. Every 3 seconds: the
// API allows 120 requests a minute per key, and asking as fast as the tunnel answers ran into
// that limit, after which nothing could be seen. If it is never listed, say why here.
function pause(ms) {
    var until = Date.now() + ms;
    while (Date.now() < until) {
        // Maestro's scripts have no timers.
    }
}
if (OFFER_DRIVER_ID) {
    var query = API_URL + '/v1/orders?nearby=' + OFFER_DRIVER_ID + '&adhoc=1&unassigned=1&dispatched=1&limit=-1';
    var deadline = Date.now() + 45000;
    var listed = false;
    var lastStatus = null;
    while (!listed && Date.now() < deadline) {
        pause(3000);
        var list = http.get(query, { headers: headers });
        lastStatus = list.status;
        if (list.status < 300) {
            var body = json(list.body);
            var rows = body && body.data ? body.data : body;
            for (var i = 0; rows && i < rows.length; i++) {
                if (rows[i].id === id) listed = true;
            }
        }
    }
    if (!listed) {
        // Matching needs her online, available and within reach of the pickup.
        var driver = http.get(API_URL + '/v1/drivers/' + OFFER_DRIVER_ID, { headers: headers });
        var d = driver.status < 300 ? json(driver.body) : {};
        d = d && d.data ? d.data : d;
        throw new Error(
            'Fleet-Ops did not offer ' + id + ' to ' + OFFER_DRIVER_ID + ' within 45 seconds (setting her ready HTTP ' + readyStatus + '; offers list HTTP ' + lastStatus +
                '; driver HTTP ' + driver.status + ': online ' + d.online + ', status ' + d.status + ', location ' + JSON.stringify(d.location) + ')'
        );
    }
    console.log('Offered ' + id + ' to ' + OFFER_DRIVER_ID);
}
