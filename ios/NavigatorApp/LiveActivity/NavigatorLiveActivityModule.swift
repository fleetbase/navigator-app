//
//  NavigatorLiveActivityModule.swift
//  NavigatorApp
//
//  Starts, updates and ends the waypoint Live Activity from JavaScript, and hands
//  back what the driver did outside the app: "Arrived" pressed on the lock screen
//  (WaypointArrivedIntent), and a notification action answered while the app was
//  not running (see NavigatorNotificationActionBuffer).
//
//  A classic module (RCT_EXTERN_MODULE in NavigatorLiveActivityModule.m), which the
//  New Architecture loads through its interop layer, as it does
//  react-native-notifications' own module. ActivityKit is iOS 16.2+ here; on older
//  systems every call answers "not supported" and does nothing.
//

import Foundation
import React

#if canImport(ActivityKit)
import ActivityKit
#endif

@objc(NavigatorLiveActivity)
class NavigatorLiveActivityModule: RCTEventEmitter {
    private var hasListeners = false
    private var observer: NSObjectProtocol?

    override init() {
        super.init()
        observer = NotificationCenter.default.addObserver(forName: NavigatorPendingActions.changed, object: nil, queue: .main) { [weak self] _ in
            self?.emitPending()
        }
    }

    deinit {
        if let observer = observer { NotificationCenter.default.removeObserver(observer) }
    }

    @objc override static func requiresMainQueueSetup() -> Bool { false }

    override func supportedEvents() -> [String]! { ["NavigatorLiveActivityAction"] }

    override func startObserving() { hasListeners = true }

    override func stopObserving() { hasListeners = false }

    private func emitPending() {
        guard hasListeners else { return }
        sendEvent(withName: "NavigatorLiveActivityAction", body: [:])
    }

    // MARK: Live Activity

    @objc(isSupported:reject:)
    func isSupported(_ resolve: RCTPromiseResolveBlock, reject _: RCTPromiseRejectBlock) {
        #if canImport(ActivityKit)
        if #available(iOS 16.2, *) {
            resolve(ActivityAuthorizationInfo().areActivitiesEnabled)
            return
        }
        #endif
        resolve(false)
    }

    /// Starts the activity, or updates the one already running: there is only ever one.
    @objc(start:state:resolve:reject:)
    func start(_ driverId: String, state: NSDictionary, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        #if canImport(ActivityKit)
        if #available(iOS 16.2, *) {
            guard let content = decode(state) else {
                reject("invalid_state", "The Live Activity state could not be read.", nil)
                return
            }
            Task {
                let running = Activity<NavigatorWaypointAttributes>.activities
                if let current = running.first(where: { $0.activityState == .active || $0.activityState == .stale }) {
                    // One activity, never one per order. Any extra left over from a crash goes.
                    for other in running where other.id != current.id {
                        await other.end(nil, dismissalPolicy: .immediate)
                    }
                    await current.update(ActivityContent(state: content, staleDate: nil))
                    resolve(current.id)
                    return
                }
                do {
                    let activity = try Activity.request(
                        attributes: NavigatorWaypointAttributes(driverId: driverId),
                        content: ActivityContent(state: content, staleDate: nil),
                        pushType: nil
                    )
                    resolve(activity.id)
                } catch {
                    reject("start_failed", error.localizedDescription, error)
                }
            }
            return
        }
        #endif
        resolve(nil)
    }

    @objc(update:resolve:reject:)
    func update(_ state: NSDictionary, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        #if canImport(ActivityKit)
        if #available(iOS 16.2, *) {
            guard let content = decode(state) else {
                reject("invalid_state", "The Live Activity state could not be read.", nil)
                return
            }
            Task {
                let running = Activity<NavigatorWaypointAttributes>.activities
                for activity in running {
                    await activity.update(ActivityContent(state: content, staleDate: nil))
                }
                resolve(!running.isEmpty)
            }
            return
        }
        #endif
        resolve(false)
    }

    @objc(end:reject:)
    func end(_ resolve: @escaping RCTPromiseResolveBlock, reject _: @escaping RCTPromiseRejectBlock) {
        #if canImport(ActivityKit)
        if #available(iOS 16.2, *) {
            Task {
                for activity in Activity<NavigatorWaypointAttributes>.activities {
                    await activity.end(nil, dismissalPolicy: .immediate)
                }
                resolve(true)
            }
            return
        }
        #endif
        resolve(false)
    }

    // MARK: Things done outside the app

    /// "Arrived" pressed on the activity, oldest first; each is handed over once.
    @objc(takePendingActions:reject:)
    func takePendingActions(_ resolve: RCTPromiseResolveBlock, reject _: RCTPromiseRejectBlock) {
        resolve(NavigatorPendingActions.take())
    }

    /// Notification actions answered before JavaScript was listening (a cold start in the background).
    @objc(takeNotificationActions:reject:)
    func takeNotificationActions(_ resolve: RCTPromiseResolveBlock, reject _: RCTPromiseRejectBlock) {
        resolve(NavigatorNotificationActionBuffer.take())
    }

    #if canImport(ActivityKit)
    @available(iOS 16.2, *)
    private func decode(_ state: NSDictionary) -> NavigatorWaypointAttributes.ContentState? {
        guard JSONSerialization.isValidJSONObject(state),
              let data = try? JSONSerialization.data(withJSONObject: state) else { return nil }
        return try? JSONDecoder().decode(NavigatorWaypointAttributes.ContentState.self, from: data)
    }
    #endif
}

/// Notification actions with Navigator's own identifiers, kept from launch until
/// JavaScript asks for them. react-native-notifications hands an action response to
/// JavaScript as an event, and one that arrives while the app is being launched in
/// the background (to handle that very action) is sent before anything listens, so
/// it would be lost. The app delegate starts this before the notification centre.
@objc(NavigatorNotificationActionBuffer)
class NavigatorNotificationActionBuffer: NSObject {
    private static var buffer: [[String: Any]] = []
    private static let lock = NSLock()
    private static var started = false

    @objc static func start() {
        lock.lock()
        defer { lock.unlock() }
        guard !started else { return }
        started = true
        // react-native-notifications posts every response under this name before emitting it.
        NotificationCenter.default.addObserver(forName: Notification.Name("notificationOpened"), object: nil, queue: nil) { note in
            guard let info = note.userInfo as? [String: Any],
                  let action = info["action"] as? [String: Any],
                  let identifier = action["identifier"] as? String,
                  identifier.hasPrefix("navigator.") else { return }
            lock.lock()
            buffer.append(info)
            if buffer.count > 20 { buffer.removeFirst(buffer.count - 20) }
            lock.unlock()
        }
    }

    static func take() -> [[String: Any]] {
        lock.lock()
        defer { lock.unlock() }
        let taken = buffer
        buffer.removeAll()
        return taken
    }
}
