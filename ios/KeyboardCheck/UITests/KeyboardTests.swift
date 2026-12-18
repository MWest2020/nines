// Typing in the terminal on an iOS simulator (docs/how-to/ios.md, "The keyboard on a simulator"; issue #98).
// Drives the Nines app that .github/workflows/ios-sim.yml installed, with a save seeded in front of the
// disk-full rack (seed.mjs). Each finding is printed as a line "KEYBOARD-CHECK: ..." for the job summary,
// and every step leaves a screenshot in the result bundle.

import XCTest

final class KeyboardTests: XCTestCase {
    private let app = XCUIApplication(bundleIdentifier: "work.westerweel.nines")

    override func setUp() {
        continueAfterFailure = true
    }

    private func shot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }

    private func note(_ line: String) {
        print("KEYBOARD-CHECK: \(line)")
    }

    private var keyboard: XCUIElement { app.keyboards.firstMatch }
    /// A real software keyboard, not only the bar iOS shows above a Mac keyboard.
    private var fullKeyboard: Bool { keyboard.exists && keyboard.frame.height >= 150 && keyboard.keys.count > 10 }
    private var input: XCUIElement { app.textFields["Command line"] }

    /// Start the game in `orientation` and tap "Use or talk" in front of the rack.
    private func openTerminal(_ orientation: UIDeviceOrientation, _ tag: String) {
        XCUIDevice.shared.orientation = orientation
        app.launch()
        let use = app.buttons["Use or talk"]
        XCTAssertTrue(use.waitForExistence(timeout: 90), "\(tag): the game shows its Use button")
        sleep(3) // the map fades in
        shot("\(tag)-1-village")
        use.tap()
        sleep(2)
        shot("\(tag)-2-after-use")
    }

    /// The command line sits above the keyboard and can be tapped.
    private func checkPromptVisible(_ tag: String) {
        XCTAssertTrue(fullKeyboard, "\(tag): a full software keyboard is up")
        XCTAssertTrue(input.exists, "\(tag): the command line exists")
        guard keyboard.exists, input.exists else { return }
        let i = input.frame, k = keyboard.frame
        let above = i.maxY <= k.minY + 1 && i.minY >= 0
        note("\(tag): command line \(i.debugDescription), keyboard \(k.debugDescription), above the keyboard: \(above), hittable: \(input.isHittable)")
        XCTAssertTrue(above, "\(tag): the command line is above the keyboard")
        XCTAssertTrue(input.isHittable, "\(tag): the command line can be tapped")
    }

    /// Type a command, Return, and see what happened.
    private func type(_ command: String, expect: String, _ tag: String) {
        input.typeText(command)
        let value = (input.value as? String) ?? ""
        note("\(tag): typed \"\(command)\", the field holds \"\(value)\"")
        XCTAssertTrue(value.contains(command), "\(tag): the typed text reaches the command line")
        shot("\(tag)-typed")
        input.typeText("\n")
        sleep(1)
        let out = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", expect, expect))
        note("\(tag): output with \"\(expect)\" found in the accessibility tree: \(out.count > 0)")
        XCTAssertGreaterThan(out.count, 0, "\(tag): the command's output shows")
        XCTAssertEqual((input.value as? String) ?? "", "", "\(tag): Return ran the command and emptied the field")
        note("\(tag): keyboard still up after Return: \(keyboard.exists), field now \"\((input.value as? String) ?? "")\"")
        shot("\(tag)-after-return")
    }

    /// First terminal on a fresh device, phone upright: the rotate card, then sideways.
    func test1UprightThenSideways() {
        openTerminal(.portrait, "a")
        let card = app.staticTexts["Rotate your phone"]
        note("a: rotate card in portrait: \(card.exists); keyboard up in portrait: \(keyboard.exists)")
        XCUIDevice.shared.orientation = .landscapeLeft
        sleep(3)
        shot("a-3-sideways")
        let auto = keyboard.waitForExistence(timeout: 4)
        note("a: keyboard opened by itself after turning sideways: \(auto)")
        XCTAssertTrue(input.waitForExistence(timeout: 10), "a: the command line exists")
        if !auto {
            input.tap()
            let tapped = keyboard.waitForExistence(timeout: 5)
            note("a: keyboard after a tap on the command line: \(tapped)")
        }
        XCTAssertTrue(fullKeyboard, "a: a keyboard to type with")
        shot("a-4-keyboard")
        checkPromptVisible("a landscape")
        type("echo hello", expect: "hello", "a landscape")
        checkPromptVisible("a landscape after Return")

        // back upright with the terminal open ("Stay upright" is answered by the turn)
        XCUIDevice.shared.orientation = .portrait
        sleep(3)
        shot("a-5-upright-again")
        note("a: upright again, keyboard up: \(keyboard.exists), command line exists: \(input.exists)")
        if !keyboard.exists && input.exists {
            input.tap()
            note("a: upright, keyboard after a tap: \(keyboard.waitForExistence(timeout: 5))")
        }
        XCTAssertTrue(input.exists, "a: upright, the command line exists")
        XCTAssertTrue(keyboard.exists, "a: upright, a keyboard to type with")
        if keyboard.exists {
            checkPromptVisible("a portrait")
            type("pwd", expect: "/home", "a portrait")
            checkPromptVisible("a portrait after Return")
        }
    }

    /// The usual case afterwards: the phone already sideways, the rotate card asked before.
    func test2AlreadySideways() {
        openTerminal(.landscapeLeft, "b")
        // the machine from the first test was kept: the terminal asks "Carry on" or "Start over" first
        let carry = app.buttons["Carry on"]
        if carry.waitForExistence(timeout: 3) {
            note("b: the kept machine asks first (Carry on / Start over); keyboard up while it asks: \(keyboard.exists)")
            carry.tap()
            sleep(1)
            shot("b-2b-carried-on")
        }
        let auto = keyboard.waitForExistence(timeout: 4)
        note("b: keyboard opened by itself on Use, phone sideways: \(auto)")
        XCTAssertTrue(input.waitForExistence(timeout: 10), "b: the command line exists")
        if !auto {
            input.tap()
            note("b: keyboard after a tap on the command line: \(keyboard.waitForExistence(timeout: 5))")
        }
        XCTAssertTrue(fullKeyboard, "b: a keyboard to type with")
        shot("b-3-keyboard")
        checkPromptVisible("b landscape")
        type("df -h", expect: "sdb1", "b landscape")
        checkPromptVisible("b landscape after Return")
    }
}
