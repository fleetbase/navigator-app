// A new ad-hoc job near the second driver, made and dispatched through the API with the app's
// key. Fleet-Ops offers it to the nearest available driver (her) with a countdown, and rings her
// phone, which raises the incoming offer. A new job each time: an offer already open when the app
// starts stays on the Offers screen, so a retry needs its own.
var response = http.post(API_URL + '/v1/orders', {
    headers: { Authorization: 'Bearer ' + API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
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
output.incoming = json(response.body).id;
console.log('Offered ' + output.incoming);
