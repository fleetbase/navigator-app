// A new ad-hoc job near the second driver, made and dispatched through the API with the app's
// key. Fleet-Ops offers it to the nearest available driver (her) with a countdown. A new job each
// time, so a retry has a fresh countdown.
var headers = { Authorization: 'Bearer ' + API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' };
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
    if (!listed) throw new Error('Fleet-Ops did not offer ' + id + ' to ' + OFFER_DRIVER_ID + ' within 45 seconds');
    console.log('Offered ' + id + ' to ' + OFFER_DRIVER_ID);
}
