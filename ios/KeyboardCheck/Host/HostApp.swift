// An empty app: the UI-test runner needs a target app; the test drives Nines by its bundle ID.
import SwiftUI

@main
struct HostApp: App {
    var body: some Scene {
        WindowGroup { Text("Keyboard check host") }
    }
}
