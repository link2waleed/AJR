import WidgetKit
import SwiftUI

// MARK: - Formatter Cache (Performance Optimization for Widgets)

class FormatterCache {
    static let iso8601Fractional: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()
    static let iso8601: ISO8601DateFormatter = {
        return ISO8601DateFormatter()
    }()
}

// MARK: - Shared Data Model

struct AJRWidgetData: Codable {
    let salah: RingData
    let quran: RingData
    let dhikr: RingData
    let journal: RingData?
    let overallProgress: Int
    var nextSalah: NextSalahData
    let circleData: CircleData
    var hasJournalActive: Bool?
    let lastUpdated: String?

    struct RingData: Codable {
        let percentage: Int
        var completed: Int?
        var total: Int?
        var isActive: Bool?
    }

    struct NextSalahData: Codable {
        let name: String
        let timeRemaining: String
        let timeString: String
        var targetDateString: String?
        var schedule: [ScheduleItem]?
        
        struct ScheduleItem: Codable {
            let name: String
            let timeString: String
            let targetDateString: String
            var targetDate: Date? {
                if let d = FormatterCache.iso8601Fractional.date(from: targetDateString) { return d }
                return FormatterCache.iso8601.date(from: targetDateString)
            }
        }
        
        var targetDate: Date? {
            guard let dateString = targetDateString else { return nil }
            if let d = FormatterCache.iso8601Fractional.date(from: dateString) { return d }
            return FormatterCache.iso8601.date(from: dateString)
        }
    }
    
    struct CircleData: Codable {
        let hasCircles: Bool
        let name: String
        let percentage: Int
        let otherCirclesCount: Int
    }

    static let placeholder = AJRWidgetData(
        salah: RingData(percentage: 60, completed: 3, total: 5, isActive: true),
        quran: RingData(percentage: 45, isActive: true),
        dhikr: RingData(percentage: 80, isActive: true),
        journal: RingData(percentage: 30, isActive: true),
        overallProgress: 62,
        nextSalah: NextSalahData(name: "Maghrib", timeRemaining: "2h 15m", timeString: "7:32 PM"),
        circleData: CircleData(hasCircles: true, name: "Quran Circle", percentage: 65, otherCirclesCount: 2),
        hasJournalActive: true,
        lastUpdated: nil
    )
}

// MARK: - Shared Data Reader

struct SharedDataReader {
    static let appGroup = "group.team886wd44fqb.ajr.app"
    static let dataKey = "ajr_widget_data"

    static func read() -> AJRWidgetData {
        guard let defaults = UserDefaults(suiteName: appGroup),
              let jsonString = defaults.string(forKey: dataKey),
              let data = jsonString.data(using: .utf8) else {
            return .placeholder
        }

        do {
            return try JSONDecoder().decode(AJRWidgetData.self, from: data)
        } catch {
            print("AJR Widget: Failed to decode data – \(error)")
            return .placeholder
        }
    }
}

// MARK: - Timeline Entry

struct AJREntry: TimelineEntry {
    let date: Date
    let data: AJRWidgetData
}

// MARK: - Extension for Date Rollover Reset

extension AJRWidgetData {
    func checkAndResetForDate(_ checkDate: Date) -> AJRWidgetData {
        guard let lastUpdatedString = lastUpdated else { return self }
        
        let lastUpdatedDate: Date
        if let d = FormatterCache.iso8601Fractional.date(from: lastUpdatedString) {
            lastUpdatedDate = d
        } else if let d = FormatterCache.iso8601.date(from: lastUpdatedString) {
            lastUpdatedDate = d
        } else {
            return self
        }
        
        let calendar = Calendar.current
        if !calendar.isDate(lastUpdatedDate, inSameDayAs: checkDate) && checkDate > lastUpdatedDate {
            let resetSalah = RingData(percentage: 0, completed: 0, total: salah.total, isActive: salah.isActive)
            let resetQuran = RingData(percentage: 0, completed: 0, total: quran.total, isActive: quran.isActive)
            let resetDhikr = RingData(percentage: 0, completed: 0, total: dhikr.total, isActive: dhikr.isActive)
            let resetJournal = journal != nil ? RingData(percentage: 0, completed: 0, total: journal?.total, isActive: journal?.isActive) : nil
            
            return AJRWidgetData(
                salah: resetSalah,
                quran: resetQuran,
                dhikr: resetDhikr,
                journal: resetJournal,
                overallProgress: 0,
                nextSalah: nextSalah,
                circleData: circleData,
                hasJournalActive: hasJournalActive,
                lastUpdated: lastUpdated
            )
        }
        
        return self
    }

    /// Dynamically computes the active widget state for any exact moment in time
    func data(for date: Date) -> AJRWidgetData {
        // 1. Check for date rollover to reset rings
        var newData = self.checkAndResetForDate(date)
        
        // 2. Compute the correct nextSalah based on the schedule for this exact date
        if let schedule = self.nextSalah.schedule, !schedule.isEmpty {
            // Find the first prayer in the schedule that is strictly AFTER 'date'
            if let nextPrayer = schedule.first(where: { ($0.targetDate ?? .distantPast) > date }) {
                newData.nextSalah = AJRWidgetData.NextSalahData(
                    name: nextPrayer.name,
                    timeRemaining: "—", // Timer styling handles the countdown
                    timeString: nextPrayer.timeString,
                    targetDateString: nextPrayer.targetDateString,
                    schedule: schedule
                )
            } else {
                // If we ran out of schedule buffer, fallback
                newData.nextSalah = AJRWidgetData.NextSalahData(
                    name: "—",
                    timeRemaining: "—",
                    timeString: "—",
                    targetDateString: nil,
                    schedule: schedule
                )
            }
        }
        
        return newData
    }
}

// MARK: - Timeline Provider

struct AJRTimelineProvider: TimelineProvider {
    func placeholder(in context: Context) -> AJREntry {
        AJREntry(date: .now, data: .placeholder)
    }

    func getSnapshot(in context: Context, completion: @escaping (AJREntry) -> Void) {
        let rawData = SharedDataReader.read()
        let entry = AJREntry(date: .now, data: rawData.data(for: .now))
        completion(entry)
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<AJREntry>) -> Void) {
        let rawData = SharedDataReader.read()
        let now = Date()
        
        var entries: [AJREntry] = []

        // 1. Entry for right now
        entries.append(AJREntry(date: now, data: rawData.data(for: now)))

        // 2. Entries for every exact moment a future prayer starts
        if let schedule = rawData.nextSalah.schedule {
            for item in schedule {
                if let targetDate = item.targetDate, targetDate > now {
                    // This generates an entry that automatically transitions to the next prayer
                    // exactly when this prayer time hits.
                    entries.append(AJREntry(date: targetDate, data: rawData.data(for: targetDate)))
                }
            }
        }

        // 3. Entry for midnight rollover (dynamically resets rings if necessary)
        let calendar = Calendar.current
        if let nextMidnight = calendar.nextDate(after: now, matching: DateComponents(hour: 0, minute: 0, second: 0), matchingPolicy: .nextTime) {
            entries.append(AJREntry(date: nextMidnight, data: rawData.data(for: nextMidnight)))
        }

        // Sort entries chronologically for WidgetKit
        entries.sort { $0.date < $1.date }

        // Refresh at minimum every 30 minutes to ensure data stays somewhat fresh, 
        // even if timeline boundaries haven't been crossed
        let nextUpdate = Calendar.current.date(byAdding: .minute, value: 30, to: now)!
        let timeline = Timeline(entries: entries, policy: .after(nextUpdate))
        completion(timeline)
    }
}
