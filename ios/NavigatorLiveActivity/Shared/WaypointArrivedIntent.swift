//
//  WaypointArrivedIntent.swift
//  Compiled into both the app and the NavigatorLiveActivity extension.
//
//  "Arrived" on the lock screen (iOS 17 and later): marks the waypoint without
//  unlocking the phone or opening the app. A LiveActivityIntent runs in the app's
//  own process, so the arrival is handed to the app (which sends it through its
//  offline queue) and the activity says "arrived" straight away. On iOS 16 the
//  button is a link into the app instead.
//

import Foundation

#if canImport(AppIntents) && canImport(ActivityKit)
import ActivityKit
import AppIntents

@available(iOS 17.0, *)
public struct WaypointArrivedIntent: LiveActivityIntent {
    public static var title: LocalizedStringResource = "Arrived"
    public static var isDiscoverable: Bool = false
    public static var openAppWhenRun: Bool = false

    @Parameter(title: "Waypoint")
    public var waypointKey: String

    public init() {}

    public init(waypointKey: String) {
        self.waypointKey = waypointKey
    }

    public func perform() async throws -> some IntentResult {
        NavigatorPendingActions.record(kind: "arrived", waypointKey: waypointKey)
        // Said at once on the activity; the app replaces it with what the server answers.
        for activity in Activity<NavigatorWaypointAttributes>.activities {
            var state = activity.content.state
            guard state.waypointKey == waypointKey, !state.arrived else { continue }
            state.arrived = true
            await activity.update(ActivityContent(state: state, staleDate: nil))
        }
        return .result()
    }
}
#endif
