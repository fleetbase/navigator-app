//
//  NavigatorWaypointAttributes.swift
//  Compiled into both the app and the NavigatorLiveActivity extension.
//
//  The Live Activity for the waypoint the driver is heading to (design s193, Live
//  Activity idea A). One activity for the whole route, never one per order: the app
//  starts it when the driver is online with somewhere to go, updates it as the next
//  waypoint, the arrival time and the progress change, and ends it when the driver
//  goes offline or the last waypoint is done.
//
//  Every word on it is worked out by the app (in the driver's language) and sent in
//  the content state, so the extension only lays it out.
//

import Foundation

#if canImport(ActivityKit)
import ActivityKit

@available(iOS 16.1, *)
public struct NavigatorWaypointAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        /// Which waypoint this is about: the app's own key (`stop:…` or `order:…:n`).
        public var waypointKey: String
        public var manifestId: String?
        public var stopId: String?
        public var orderId: String?
        /// Its number in the driver's day, as on Home and the map.
        public var number: Int
        /// The marker's colour from the map, `#RRGGBB`.
        public var markerHex: String
        /// "NEXT · DROPOFF", or "YOU ARE HERE · DROPOFF" once arrived.
        public var eyebrow: String
        public var name: String
        /// The order's tracking number, shown in full and monospaced.
        public var identifier: String?
        /// "2 items · collect $48.00 cash".
        public var detail: String?
        /// "10:42": the arrival time.
        public var arriveText: String?
        /// "3.2 km · 9 min".
        public var awayText: String?
        /// "9 min", for the Dynamic Island.
        public var etaShort: String?
        /// "On time" / "Late".
        public var status: String?
        /// `success`, `warning` or `none`.
        public var statusTone: String
        /// No signal: the arrival time is frozen and shown grey.
        public var stale: Bool
        /// "updated 10:31".
        public var staleText: String?
        public var done: Int
        public var total: Int
        /// "3 of 12 waypoints · finish about 15:10".
        public var progressText: String
        /// "Merlion Express · Online".
        public var header: String
        /// The Arrived button marks the waypoint (a route waypoint) rather than opening it.
        public var canArrive: Bool
        public var arrived: Bool
        public var arrivedLabel: String
        public var navigateLabel: String
        public var openLabel: String
        /// Deep links into the app.
        public var openURL: String
        public var arriveURL: String
        public var navigateURL: String?
    }

    public var driverId: String

    public init(driverId: String) {
        self.driverId = driverId
    }
}
#endif

/// Things the driver did on the Live Activity that the app has to act on (send the
/// arrival to the server). Kept until the app's JavaScript takes them, so one done
/// while the app was not running is not lost.
public enum NavigatorPendingActions {
    static let key = "navigator.liveActivity.pendingActions"
    public static let changed = Notification.Name("NavigatorLiveActivityPendingActionsChanged")

    public static func record(kind: String, waypointKey: String) {
        let defaults = UserDefaults.standard
        var list = defaults.array(forKey: key) as? [[String: Any]] ?? []
        list.append(["kind": kind, "waypointKey": waypointKey, "at": Date().timeIntervalSince1970 * 1000])
        // A handful at most; anything older than that has long been overtaken.
        if list.count > 10 { list.removeFirst(list.count - 10) }
        defaults.set(list, forKey: key)
        NotificationCenter.default.post(name: changed, object: nil)
    }

    public static func take() -> [[String: Any]] {
        let defaults = UserDefaults.standard
        let list = defaults.array(forKey: key) as? [[String: Any]] ?? []
        defaults.removeObject(forKey: key)
        return list
    }
}
