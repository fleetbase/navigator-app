//
//  NavigatorLiveActivity.swift
//  NavigatorLiveActivity (widget extension, iOS 16.2+)
//
//  Live Activity idea A (design s193): the waypoint being headed to, on the lock
//  screen and in the Dynamic Island (compact, expanded on a long press, and minimal
//  when another app's activity is also live). Laid out from the content state the
//  app sends; nothing here asks anything of the server.
//

import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

@main
struct NavigatorLiveActivityBundle: WidgetBundle {
    var body: some Widget {
        NavigatorWaypointLiveActivity()
    }
}

// MARK: - Colours and type from the mockup

private extension Color {
    init(hex: String) {
        var value: UInt64 = 0
        let clean = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        Scanner(string: clean).scanHexInt64(&value)
        if clean.count != 6 { value = 0x3D7BFA }
        self.init(
            red: Double((value >> 16) & 0xFF) / 255,
            green: Double((value >> 8) & 0xFF) / 255,
            blue: Double(value & 0xFF) / 255
        )
    }

    static let laText = Color(hex: "#F2F5F9")
    static let laSecondary = Color(hex: "#C3CEDD")
    static let laMuted = Color(hex: "#A3B1C6")
    static let laEyebrow = Color(hex: "#8FB4FF")
    static let laSuccess = Color(hex: "#7BE0A8")
    static let laWarning = Color(hex: "#F5B341")
    static let laPrimary = Color(hex: "#2E63D9")
    static let laDone = Color(hex: "#2FBF71")
    static let laCurrent = Color(hex: "#3D7BFA")
    static let laAhead = Color(hex: "#223046")
    static let laCard = Color(hex: "#0A0F17")
    static let laIslandButton = Color(hex: "#1C1C1E")
}

/// Geist, as the app uses, with the system font standing in if it cannot be loaded.
private func geist(_ size: CGFloat, _ weight: Font.Weight) -> Font {
    let name: String
    switch weight {
    case .heavy, .black: name = "Geist-ExtraBold"
    case .bold, .semibold: name = "Geist-Bold"
    case .medium: name = "Geist-Medium"
    default: name = "Geist-Regular"
    }
    return Font.custom(name, size: size).weight(weight)
}

private func geistMono(_ size: CGFloat) -> Font {
    Font.custom("GeistMono-Regular", size: size)
}

private typealias State = NavigatorWaypointAttributes.ContentState

private extension State {
    var statusColor: Color {
        switch statusTone {
        case "warning", "danger": return .laWarning
        case "success": return .laSuccess
        default: return .laMuted
        }
    }

    /// The arrival figures freeze and turn grey without signal.
    var etaColor: Color { stale ? .laMuted : .laSuccess }

    var open: URL? { URL(string: openURL) }
    var arrive: URL? { URL(string: arriveURL) }
    var navigate: URL? { navigateURL.flatMap { URL(string: $0) } }
}

// MARK: - Pieces

/// The waypoint marker, its colour and number as on the map.
private struct Marker: View {
    let state: State
    var size: CGFloat
    var border: CGFloat
    var fontSize: CGFloat

    var body: some View {
        ZStack {
            Circle().fill(Color(hex: state.markerHex))
            Circle().strokeBorder(Color.white, lineWidth: border)
            Text("\(state.number)")
                .font(geist(fontSize, .heavy))
                .monospacedDigit()
                .foregroundColor(.white)
                .minimumScaleFactor(0.6)
                .lineLimit(1)
                .padding(.horizontal, 2)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// The progress strip from Home: a segment per waypoint, done, current, ahead.
private struct ProgressStrip: View {
    let state: State

    var body: some View {
        let total = max(state.total, 1)
        // More waypoints than fit: each segment stands for a share of the day.
        let count = min(total, 24)
        let doneSegments = total <= 24 ? state.done : Int((Double(state.done) / Double(total) * Double(count)).rounded(.down))
        HStack(spacing: 3) {
            ForEach(0..<count, id: \.self) { index in
                Capsule()
                    .fill(index < doneSegments ? Color.laDone : index == doneSegments ? Color.laCurrent : Color.laAhead)
                    .frame(height: 6)
            }
        }
        .accessibilityHidden(true)
    }
}

/// The app's mark: the navigation arrow on the brand blue.
private struct AppMark: View {
    var body: some View {
        RoundedRectangle(cornerRadius: 6, style: .continuous)
            .fill(Color.laPrimary)
            .frame(width: 22, height: 22)
            .overlay(
                Image(systemName: "location.north.fill")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundColor(.white)
            )
            .accessibilityHidden(true)
    }
}

private struct PillLabel: View {
    let text: String
    let background: Color
    let foreground: Color
    let height: CGFloat
    let radius: CGFloat
    let size: CGFloat
    let weight: Font.Weight

    var body: some View {
        Text(text)
            .font(geist(size, weight))
            .foregroundColor(foreground)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .frame(maxWidth: .infinity)
            .frame(height: height)
            .background(RoundedRectangle(cornerRadius: radius, style: .continuous).fill(background))
    }
}

/// Arrived: an App Intent where the waypoint can be marked from here (iOS 17), else a link into the app.
/// Once arrived, the same place opens the waypoint.
private struct ArrivedButton: View {
    let state: State
    let height: CGFloat
    let radius: CGFloat
    let size: CGFloat

    var body: some View {
        let label = PillLabel(text: state.arrived ? state.openLabel : state.arrivedLabel, background: .laPrimary, foreground: .white, height: height, radius: radius, size: size, weight: .heavy)
        if state.arrived {
            if let url = state.open { Link(destination: url) { label } } else { label }
        } else if state.canArrive, #available(iOS 17.0, *) {
            Button(intent: WaypointArrivedIntent(waypointKey: state.waypointKey)) { label }
                .buttonStyle(.plain)
        } else if let url = state.arrive {
            Link(destination: url) { label }
        } else {
            label
        }
    }
}

// MARK: - Lock screen

private struct LockScreenView: View {
    let state: State

    /*
     * iOS gives a lock-screen Live Activity at most 160 points of height and
     * crops anything taller, top and bottom. Everything here is sized to fit:
     * no separate header row (the On time / Late status sits on the progress
     * line), a 36-point marker and 38-point buttons.
     */
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 10) {
                Marker(state: state, size: 36, border: 3, fontSize: 15)
                VStack(alignment: .leading, spacing: 1) {
                    Text(state.eyebrow)
                        .font(geist(11, .heavy))
                        .tracking(0.66)
                        .foregroundColor(.laEyebrow)
                        .lineLimit(1)
                    Text(state.name)
                        .font(geist(17, .heavy))
                        .foregroundColor(.laText)
                        .lineLimit(1)
                    if let identifier = state.identifier {
                        Text(identifier)
                            .font(geistMono(11))
                            .foregroundColor(.laMuted)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                VStack(alignment: .trailing, spacing: 0) {
                    if let arrive = state.arriveText {
                        Text(arrive)
                            .font(geist(22, .heavy))
                            .monospacedDigit()
                            .foregroundColor(state.stale ? .laMuted : .laText)
                            .lineLimit(1)
                    }
                    if let away = state.stale ? (state.staleText ?? state.awayText) : state.awayText {
                        Text(away)
                            .font(geist(11, .regular))
                            .monospacedDigit()
                            .foregroundColor(.laMuted)
                            .lineLimit(1)
                    }
                }
                .fixedSize()
            }

            VStack(alignment: .leading, spacing: 4) {
                ProgressStrip(state: state)
                HStack(spacing: 6) {
                    Text(state.progressText)
                        .font(geist(12, .regular))
                        .monospacedDigit()
                        .foregroundColor(.laSecondary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.85)
                    Spacer(minLength: 4)
                    if let status = state.status {
                        Text(status)
                            .font(geist(12, .heavy))
                            .monospacedDigit()
                            .foregroundColor(state.stale ? .laMuted : state.statusColor)
                            .lineLimit(1)
                    }
                }
            }

            HStack(spacing: 8) {
                let navigate = PillLabel(text: state.navigateLabel, background: Color.white.opacity(0.12), foreground: .laText, height: 38, radius: 12, size: 14, weight: .bold)
                if let url = state.navigate { Link(destination: url) { navigate } } else { navigate }
                ArrivedButton(state: state, height: 38, radius: 12, size: 15)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .activityBackgroundTint(Color.laCard.opacity(0.86))
        .activitySystemActionForegroundColor(.laText)
        .widgetURL(state.open)
    }
}

// MARK: - Dynamic Island, expanded

private struct ExpandedView: View {
    let state: State

    var body: some View {
        VStack(spacing: 12) {
            HStack(spacing: 10) {
                Marker(state: state, size: 32, border: 2.5, fontSize: 14)
                VStack(alignment: .leading, spacing: 0) {
                    Text(state.name)
                        .font(geist(16, .heavy))
                        .foregroundColor(.laText)
                        .lineLimit(1)
                    if let detail = state.detail ?? state.identifier {
                        Text(detail)
                            .font(geist(12, .regular))
                            .foregroundColor(.laMuted)
                            .lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if let eta = state.etaShort ?? state.arriveText {
                    Text(eta)
                        .font(geist(22, .heavy))
                        .monospacedDigit()
                        .foregroundColor(state.etaColor)
                        .lineLimit(1)
                        .fixedSize()
                }
            }
            HStack(spacing: 8) {
                let open = PillLabel(text: state.openLabel, background: .laIslandButton, foreground: .laText, height: 40, radius: 20, size: 14, weight: .bold)
                if let url = state.open { Link(destination: url) { open } } else { open }
                if state.arrived {
                    // Arrived already: opening the waypoint is the one thing left to do here.
                    EmptyView()
                } else {
                    ArrivedButton(state: state, height: 40, radius: 20, size: 14)
                }
            }
        }
        .padding(.horizontal, 4)
        .padding(.bottom, 2)
    }
}

// MARK: - The activity

struct NavigatorWaypointLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: NavigatorWaypointAttributes.self) { context in
            LockScreenView(state: context.state)
        } dynamicIsland: { context in
            let state = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) {
                    ExpandedView(state: state)
                }
            } compactLeading: {
                Marker(state: state, size: 24, border: 2, fontSize: 11)
            } compactTrailing: {
                Text(state.etaShort ?? state.arriveText ?? "")
                    .font(geist(14, .heavy))
                    .monospacedDigit()
                    .foregroundColor(state.etaColor)
                    .lineLimit(1)
            } minimal: {
                // Another app's activity is live too: just the waypoint marker.
                Marker(state: state, size: 22, border: 2, fontSize: 10)
            }
            .widgetURL(state.open)
            .keylineTint(Color(hex: state.markerHex))
        }
    }
}
