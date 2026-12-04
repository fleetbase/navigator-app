// A new ad-hoc job near the second driver, made and dispatched through the API with the app's
// key. Fleet-Ops offers it to the nearest available driver (her) with a countdown. A new job each
// time, so a retry has a fresh countdown.
var headers = { Authorization: 'Bearer ' + API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' };

// Fleet-Ops offers a job only to a driver who is online, available and near the pickup. Several
// devices sign in as her during a capture, and one of them may have left her otherwise, so set
// her that way first (where this flow put the phone).
if (OFFER_DRIVER_ID) {
    var ready = http.put(API_URL + '/v1/drivers/' + OFFER_DRIVER_ID, {
        headers: headers,
        body: JSON.stringify({ online: true, status: 'available', current_status: 'available', latitude: Number(LATITUDE), longitude: Number(LONGITUDE) }),
    });
    if (ready.status >= 300) console.log('Could not set ' + OFFER_DRIVER_ID + ' ready: HTTP ' + ready.status + ' ' + String(ready.body).slice(0, 200));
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
// for her with the query the app makes, so the app finds it when it opens; if it never is, say so
// here rather than as a missing button.
if (OFFER_DRIVER_ID) {
    var query = API_URL + '/v1/orders?nearby=' + OFFER_DRIVER_ID + '&adhoc=1&unassigned=1&dispatched=1&limit=-1';
    var deadline = Date.now() + 45000;
    var listed = false;
    while (!listed && Date.now() < deadline) {
        var list = http.get(query, { headers: headers });
        if (list.status < 300) {
            var body = json(list.body);
            var rows = body && body.data ? body.data : body;
            for (var i = 0; rows && i < rows.length; i++) {
                if (rows[i].id === id) listed = true;
            }
        }
    }
    if (!listed) {
        // Say why: matching needs her online, available and within reach of the pickup.
        var driver = http.get(API_URL + '/v1/drivers/' + OFFER_DRIVER_ID, { headers: headers });
        var d = driver.status < 300 ? json(driver.body) : {};
        throw new Error('Fleet-Ops did not offer ' + id + ' to ' + OFFER_DRIVER_ID + ' within 45 seconds (online ' + d.online + ', status ' + d.status + ', location ' + JSON.stringify(d.location) + ')');
    }
    console.log('Offered ' + id + ' to ' + OFFER_DRIVER_ID);
}
