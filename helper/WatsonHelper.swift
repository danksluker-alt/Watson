// watson-helper: the native half of Watson.
//
// Electron starts this binary and talks to it over stdin/stdout, one JSON
// object per line. It owns everything that needs macOS frameworks:
//   - on-device speech recognition (Speech framework), with live partials
//   - the spoken voice (AVSpeechSynthesizer), played through the same audio
//     engine as the microphone so Apple's echo cancellation can remove it
//   - the natural (neural) voice: audio the app makes with Kokoro, played the
//     same way (speak.audio holds a sentence's place, speak.audio.data fills it)
//   - barge-in: if you talk over Watson, it stops speaking
//   - Accessibility: typing a request into another app (Claude, ChatGPT, ...)
//     and reading that app's window text back
//   - where the Mac is (Location Services, one fix at a time, city by Apple's geocoder)
//
// Commands in:  {"id":"r1","cmd":"listen.start"}
// Events out:   {"ev":"partial","text":"..."}  or  {"ev":"result","id":"r1","ok":true,"data":{...}}

import AppKit
import ApplicationServices
import AVFoundation
import Accelerate
import Carbon
import CoreAudio
import CoreLocation
import EventKit
import Foundation
import NaturalLanguage
import PDFKit
import ImageIO
import ScreenCaptureKit
import Speech
import Vision

// MARK: - Output

let outQueue = DispatchQueue(label: "watson.out")

func emit(_ obj: [String: Any]) {
    outQueue.async {
        guard let data = try? JSONSerialization.data(withJSONObject: obj),
              var line = String(data: data, encoding: .utf8) else { return }
        line += "\n"
        FileHandle.standardOutput.write(line.data(using: .utf8)!)
    }
}

func log(_ message: String) { emit(["ev": "log", "message": message]) }

func reply(_ id: String?, ok: Bool = true, data: Any? = nil, error: String? = nil) {
    guard let id else { return }
    var obj: [String: Any] = ["ev": "result", "id": id, "ok": ok]
    if let data { obj["data"] = data }
    if let error { obj["error"] = error }
    emit(obj)
}

// MARK: - Small thread-safe box

final class Locked<T> {
    private var value: T
    private let lock = NSLock()
    init(_ value: T) { self.value = value }
    func get() -> T { lock.lock(); defer { lock.unlock() }; return value }
    func set(_ v: T) { lock.lock(); value = v; lock.unlock() }
}

/// The voice's shape: seven loudness bands (log-spaced, ~100 Hz to 6 kHz) of the newest 1024 samples of a
/// mic buffer, each 0-1. Only the shape matters: the app scales them by the calibrated level. Audio thread.
final class VoiceBands {
    static let count = 7
    private let n = 1024
    private let setup: FFTSetup
    private var window = [Float](repeating: 0, count: 1024)
    private var frame = [Float](repeating: 0, count: 1024)
    private var real = [Float](repeating: 0, count: 512)
    private var imag = [Float](repeating: 0, count: 512)
    private var mags = [Float](repeating: 0, count: 512)

    init?() {
        guard let s = vDSP_create_fftsetup(10, FFTRadix(kFFTRadix2)) else { return nil }
        setup = s
        vDSP_hann_window(&window, vDSP_Length(n), Int32(vDSP_HANN_NORM))
    }
    deinit { vDSP_destroy_fftsetup(setup) }

    func bands(_ samples: UnsafePointer<Float>, count: Int, sampleRate: Double) -> [Double] {
        guard count >= 256, sampleRate > 0 else { return [] }
        let m = min(count, n)
        for i in 0..<n { frame[i] = i < m ? samples[count - m + i] * window[i] : 0 }
        real.withUnsafeMutableBufferPointer { rp in
            imag.withUnsafeMutableBufferPointer { ip in
                var split = DSPSplitComplex(realp: rp.baseAddress!, imagp: ip.baseAddress!)
                frame.withUnsafeBufferPointer { fp in
                    fp.baseAddress!.withMemoryRebound(to: DSPComplex.self, capacity: n / 2) { cp in
                        vDSP_ctoz(cp, 2, &split, 1, vDSP_Length(n / 2))
                    }
                }
                vDSP_fft_zrip(setup, &split, 1, 10, FFTDirection(FFT_FORWARD))
                mags.withUnsafeMutableBufferPointer { mp in
                    vDSP_zvabs(&split, 1, mp.baseAddress!, 1, vDSP_Length(n / 2))
                }
            }
        }
        let binHz = sampleRate / Double(n)
        let lo = 100.0, hi = 6000.0
        var out: [Double] = []
        for b in 0..<VoiceBands.count {
            let f0 = lo * pow(hi / lo, Double(b) / Double(VoiceBands.count))
            let f1 = lo * pow(hi / lo, Double(b + 1) / Double(VoiceBands.count))
            let i0 = max(1, Int(f0 / binHz))
            let i1 = min(n / 2, max(i0 + 1, Int(f1 / binHz)))
            var sum: Float = 0
            for i in i0..<i1 { sum += mags[i] }
            let avg = Double(sum) / Double(i1 - i0) / Double(n)
            let db = 20 * log10(avg + 1e-9)
            out.append((max(0, min(1, (db + 80) / 50)) * 100).rounded() / 100)
        }
        return out
    }
}

// MARK: - Voice: microphone, recognition, speech

final class Voice: NSObject, AVSpeechSynthesizerDelegate {
    // Two engines. On macOS 27 (M1) voice processing works on an input-only engine, but connecting
    // any output on that engine fails with -10875 or hangs. So the mic engine never plays, and the
    // voice plays on its own engine. A bonus: Watson can speak without the mic.
    var engine = AVAudioEngine()       // microphone (with echo cancellation when it works)
    let outEngine = AVAudioEngine()    // Watson's voice; never touch its inputNode
    let player = AVAudioPlayerNode()
    var outRunning = false
    var stopOutputWork: DispatchWorkItem?
    var configObserver: NSObjectProtocol?
    var outConfigObserver: NSObjectProtocol?
    /// Voice processing (echo cancellation) failed on this Mac: the plain mic is used meanwhile. It is
    /// tried again when the mic next starts (a new listen after a pause), at most every few minutes
    /// once it has failed more than once (a failed try can cost the first second of a listen).
    var vpFailedAt: Date?
    var vpFailures = 0
    /// What the app was last told about echo cancellation (nil: nothing yet).
    var echoReported: Bool?
    /// A new listen started since the last failure: the next mic start may try echo cancellation again.
    var vpRetryArmed = false
    var voiceProcessingFailed: Bool {
        guard let at = vpFailedAt else { return false }
        let wait: Double = vpFailures <= 1 ? 0 : vpFailures == 2 ? 300 : vpFailures == 3 ? 1800 : 3600
        return !vpRetryArmed || Date().timeIntervalSince(at) < wait
    }
    func markVoiceProcessingFailed() {
        vpFailedAt = Date()
        vpFailures += 1
        vpRetryArmed = false
    }
    let playFormat = AVAudioFormat(standardFormatWithSampleRate: 24_000, channels: 1)!
    let recFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false)!
    var engineRunning = false
    var echoCancellation = true
    var inputConverter: AVAudioConverter?
    var convErrorLogged = false
    var stopEngineWork: DispatchWorkItem?

    // Recognition (main-thread state, except `request`, which the audio thread reads)
    var locale = "en-US"
    /// Names the recognizer should expect (the user's AI apps), sent by `configure`.
    var vocabulary: [String] = []
    /// "male", "female" or "" (any): which kind of voice "Best available" prefers.
    var gender = ""
    var recognizer: SFSpeechRecognizer?
    let request = Locked<SFSpeechAudioBufferRecognitionRequest?>(nil)
    var task: SFSpeechRecognitionTask?
    /// A second language you speak (`configure` altLocale, e.g. "pt-BR"): a second recognizer hears the same audio and,
    /// when the request ends, the one more sure of its words wins (each result's average segment confidence).
    var altLocale = ""
    var altRecognizer: SFSpeechRecognizer?
    let altRequest = Locked<SFSpeechAudioBufferRecognitionRequest?>(nil)
    var altTask: SFSpeechRecognitionTask?
    var altText = ""
    var altFinal: String?
    var altConfidence: Float = 0
    var mainFinal: String?
    var mainConfidence: Float = 0
    /// Waiting (≤0.8 s) for both recognizers' final words before choosing.
    var settling = false

    static func confidence(_ r: SFSpeechRecognitionResult?) -> Float {
        guard let segs = r?.bestTranscription.segments, !segs.isEmpty else { return 0 }
        return segs.map(\.confidence).reduce(0, +) / Float(segs.count)
    }
    var listening = false
    /// A live conversation is on (`mic.hold`): the mic with echo cancellation stays up between turns, so the next
    /// listen starts at once instead of rebuilding the engine (~1 s, and the first words said were lost).
    var micHeld = false
    var session = 0
    var lastText = ""
    /// A long request: the recognizer starts its text over after a pause (on device especially), without
    /// marking the earlier part final. That part is kept here (`heardKept`) and `heardSegment` is the
    /// recognizer's current text; `lastText` is both joined. (Same rule as src/shared/heardText.ts.)
    var heardKept = ""
    var heardSegment = ""
    var lastChange = Date()
    var silenceSeconds = 1.1
    /// listen.stop was asked: the mic runs a short tail, then recognition gets its final result.
    var stopping = false
    /// The words up to "Hey Watson" in a wake session that became the request (dropped from what's heard).
    var wakePrefix = ""
    /// When the mic last heard sound clearly above the room's noise (seconds since 1970), and that
    /// noise level (a slow average of quiet buffers). Audio thread. An "ummm" with no new words yet
    /// still counts as talking, so the turn isn't cut off mid-thought (idea from Coucou's VoiceEngine).
    let voicedAt = Locked<Double>(0)
    let noiseFloor = Locked<Float>(0)
    var endpointTimer: Timer?
    var lastLevelEmit = Locked<Double>(0)
    let voiceBands = VoiceBands()
    let isListening = Locked<Bool>(false)
    // "Hey Watson": an on-device-only recognition session that only looks for the wake phrase.
    // It shows nothing, sends nothing and is restarted every ~50 s. Any real listen replaces it.
    var wakeMode = false
    let wakeOnly = Locked<Bool>(false)
    var wakeTimer: Timer?
    /// When the mic last delivered audio (audio thread writes, main thread reads).
    let lastBufferAt = Locked<Double>(0)
    var micWatchdog: Timer?
    var wakeWanted = false
    var wakeStarts: [Date] = []
    var micStartedAt = Date.distantPast
    var micRestarts: [Date] = []
    // Barge-in: the audio thread notices the user's voice while Watson talks and ducks the voice
    // at once; the first real word then stops it. Only with echo cancellation (otherwise the mic
    // hears Watson itself).
    let speakingNow = Locked<Bool>(false)
    let loudFrames = Locked<Int>(0)
    /// How loud Watson's own voice is at the mic while it talks (a slow average); a voice clearly
    /// above it is someone talking over Watson. Audio thread.
    let echoFloor = Locked<Float>(0)
    /// When a voice above the playback level was last heard (seconds since 1970).
    let voiceAt = Locked<Double>(0)
    var duckedAt: Date?

    // Speech output (main-thread state)
    let synth = AVSpeechSynthesizer()
    var voiceId: String?
    var rate: Float = 0.52
    /// Sentences waiting to be spoken. `neural`: audio made by the app (Kokoro), which arrives with
    /// `speak.audio.data`; until it does, the item holds its place (and Watson counts as speaking).
    var queue: [(id: String, text: String, neural: Bool)] = []
    var audioReady: [String: AVAudioPCMBuffer] = [:]
    /// Neural items the app couldn't make audio for: they're spoken with the Apple voice instead.
    var audioFallback = Set<String>()
    var audioWait: DispatchWorkItem?
    var audioWaitId = ""
    var writingUtterance: AVSpeechUtterance?
    var pending = 0
    var generation = 0
    var spokenText = ""
    var announcedIds = Set<String>()

    override init() {
        super.init()
        synth.delegate = self
        observeConfigurationChanges()
    }

    /// Plugging in AirPods or switching devices stops an engine; restart it if we still need it.
    func observeConfigurationChanges() {
        if let configObserver { NotificationCenter.default.removeObserver(configObserver) }
        // Never `queue: .main`: the engine posts this from its own queue and waits until every observer has run, so a
        // main thread busy tearing that engine down (its dealloc waits on that same queue) deadlocked the helper for good
        // (seen switching from live talk to the hotkey: every listen.start timed out after). Take it on the posting
        // thread and do the work on main later.
        let watched = engine
        configObserver = NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: watched, queue: nil) { [weak self] _ in
            DispatchQueue.main.async {
                guard let self, self.engine === watched else { return }
                // Turning on echo cancellation itself reports a change right after we start: if audio
                // keeps flowing, there's nothing to do (the watchdog checks). Real changes later rebuild.
                if Date().timeIntervalSince(self.micStartedAt) < 1.5 { return }
                log("Audio input changed; restarting the microphone.")
                self.restartMic()
            }
        }
        if outConfigObserver == nil {
            outConfigObserver = NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: outEngine, queue: nil) { [weak self] _ in
                DispatchQueue.main.async {
                    guard let self else { return }
                    log("Audio output changed; restarting the voice.")
                    self.outRunning = false
                    if self.isSpeaking {
                        do { try self.ensureOutput() } catch { emit(["ev": "error", "message": error.localizedDescription]) }
                    }
                }
            }
        }
    }

    /// Rebuild the mic engine and, if we're listening, start it again. The recognition request
    /// keeps going: it's fed by whatever engine is running.
    func restartMic() {
        let now = Date()
        micRestarts = micRestarts.filter { now.timeIntervalSince($0) < 10 } + [now]
        if micRestarts.count > 3 {
            log("The microphone keeps failing; stopping.")
            endRecognition(cancel: true)
            emit(["ev": "error", "message": "The microphone keeps dropping out. Check the input in System Settings → Sound."])
            return
        }
        lastBufferAt.set(Date().timeIntervalSince1970)
        rebuildEngine()
        guard listening else { return }
        do { try ensureEngine(idle: wakeMode) } catch { emit(["ev": "error", "message": error.localizedDescription]) }
    }

    /// While listening, the mic must keep delivering audio. If it goes quiet for over a second
    /// (a device change can do that), rebuild it rather than listen to nothing.
    func checkMicAlive() {
        guard listening, engineRunning else { return }
        let gap = Date().timeIntervalSince1970 - lastBufferAt.get()
        // Echo cancellation delivering audio for a while: it works on this Mac again.
        if vpFailures > 0, engine.inputNode.isVoiceProcessingEnabled, gap < 0.5, Date().timeIntervalSince(micStartedAt) > 3 {
            vpFailures = 0
            vpFailedAt = nil
        }
        if gap > 1.2 {
            // Seen on an M1 with macOS 27: the echo-cancelling mic starts fine but delivers no audio
            // at all. Fall back to the plain mic, as when echo cancellation fails to start.
            if engine.inputNode.isVoiceProcessingEnabled {
                log("The echo-cancelling microphone delivered no audio for \(String(format: "%.1f", gap)) s; using the plain microphone.")
                markVoiceProcessingFailed()
            } else {
                log("The microphone stopped delivering audio for \(String(format: "%.1f", gap)) s; restarting it.")
            }
            restartMic()
        }
    }

    /// A fresh mic engine. A failed voice-processing start can leave the old one unusable.
    func rebuildEngine() {
        // Stop hearing the old engine's changes before it goes (its teardown may report one).
        if let configObserver { NotificationCenter.default.removeObserver(configObserver) }
        configObserver = nil
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        engine = AVAudioEngine()
        engineRunning = false
        observeConfigurationChanges()
    }

    /// Stops the mic and lets go of voice processing entirely (a stopped engine whose input still has voice
    /// processing on can keep other apps' sound turned down): turned off, then a fresh engine.
    func releaseEngine() {
        let hadVP = engine.inputNode.isVoiceProcessingEnabled
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        if hadVP { try? engine.inputNode.setVoiceProcessingEnabled(false) }
        rebuildEngine()
    }

    /// Starts the voice engine (output only).
    func ensureOutput() throws {
        stopOutputWork?.cancel()
        if outRunning && outEngine.isRunning { return }
        if player.engine == nil {
            outEngine.attach(player)
            outEngine.connect(player, to: outEngine.mainMixerNode, format: playFormat)
            // How loud Watson's own voice is, as it plays (`{ev:"speak.level"}`, ~16 a second): the island's
            // light and the orb pulse with the words. Read on the player's output, never the mic.
            let lastSent = Locked<Double>(0)
            player.installTap(onBus: 0, bufferSize: 1024, format: nil) { buffer, _ in
                let now = Date().timeIntervalSince1970
                guard now - lastSent.get() > 0.06, let ch = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return }
                lastSent.set(now)
                var sum: Float = 0
                for i in 0..<Int(buffer.frameLength) { sum += ch[i] * ch[i] }
                let rms = (sum / Float(buffer.frameLength)).squareRoot()
                let db = 20 * log10(max(rms, 1e-6))
                let level = Double(max(0, min(1, (db + 50) / 38)))
                DispatchQueue.main.async { emit(["ev": "speak.level", "value": level]) }
            }
        }
        outEngine.prepare()
        try outEngine.start()
        outRunning = true
        player.play()
        // A cold output device can swallow the first ~50 ms: 120 ms of silence goes ahead of the first sentence, so
        // its first syllable is heard whole.
        let frames = AVAudioFrameCount(playFormat.sampleRate * 0.12)
        if let pad = AVAudioPCMBuffer(pcmFormat: playFormat, frameCapacity: frames) {
            pad.frameLength = frames
            for c in 0..<Int(playFormat.channelCount) {
                if let f = pad.floatChannelData { memset(f[c], 0, Int(frames) * MemoryLayout<Float>.size) }
                else if let i = pad.int16ChannelData { memset(i[c], 0, Int(frames) * MemoryLayout<Int16>.size) }
            }
            player.scheduleBuffer(pad)
        }
    }

    func scheduleOutputStop() {
        stopOutputWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, !self.isSpeaking, self.outRunning else { return }
            self.player.stop()
            self.outEngine.stop()
            self.outRunning = false
        }
        stopOutputWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.0, execute: work)
    }

    static let micOff = "Watson can't use the microphone. Turn on Watson in System Settings → Privacy & Security → Microphone."
    static let speechOff = "Watson can't use speech recognition. Turn on Watson in System Settings → Privacy & Security → Speech Recognition."

    /// Checks Microphone and Speech Recognition before touching the audio engine: without them
    /// the engine fails with an unreadable Core Audio error.
    func checkPermissions() throws {
        func fail(_ message: String) -> NSError { NSError(domain: "watson", code: 3, userInfo: [NSLocalizedDescriptionKey: message]) }
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized: break
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .audio) { _ in }
            throw fail("Allow Watson to use the microphone when macOS asks, then try again.")
        default: throw fail(Voice.micOff)
        }
        switch SFSpeechRecognizer.authorizationStatus() {
        case .authorized: break
        case .notDetermined:
            SFSpeechRecognizer.requestAuthorization { _ in }
            throw fail("Allow Watson to use speech recognition when macOS asks, then try again.")
        default: throw fail(Voice.speechOff)
        }
    }

    var isSpeaking: Bool { writingUtterance != nil || pending > 0 || !queue.isEmpty }

    // MARK: Engine

    /// `idle`: only "Hey Watson" listens (Watson isn't talking, so there's no echo to cancel). Voice processing is
    /// then left off: while it runs, macOS turns every other app's sound down (even at the smallest ducking
    /// level), and "Hey Watson" keeps the mic on the whole time Watson is open, so YouTube and the browser
    /// played quieter until Watson quit. It's on only for a real listen, and released as soon as that ends.
    func ensureEngine(idle: Bool = false) throws {
        stopEngineWork?.cancel()
        // With AirPods as the default mic, Watson's voice is in your ears (no echo to cancel) and voice processing would
        // open the AirPods' mic (call mode): the plain built-in mic instead.
        let wantVP = !idle && echoCancellation && !voiceProcessingFailed && AccessoryWatch.builtInMicInstead() == nil
        if engineRunning && engine.isRunning {
            let hasVP = engine.inputNode.isVoiceProcessingEnabled
            // The running mic is the wrong kind: a plain one (from "Hey Watson") for a real listen that wants echo
            // cancellation, or one with voice processing for "Hey Watson". Rebuilt, never reconfigured in place.
            if hasVP == wantVP { return }
            releaseEngine()
        }
        let tryVP = wantVP
        if tryVP && vpFailedAt != nil { log("Trying echo cancellation again.") }
        do {
            try startEngine(voiceProcessing: tryVP)
        } catch where tryVP {
            // Seen on an M1 with macOS 27: AUVoiceIO fails to initialize (-10875). Use the plain mic
            // instead of giving up; the app then lets only the hotkey or a click interrupt Watson.
            log("Audio engine failed with echo cancellation (\((error as NSError).domain) \((error as NSError).code)); retrying without it.")
            markVoiceProcessingFailed()
            rebuildEngine()
            try startEngine(voiceProcessing: false)
        }
    }

    func startEngine(voiceProcessing: Bool) throws {
        engineRunning = false
        let input = engine.inputNode
        if voiceProcessing {
            do {
                try input.setVoiceProcessingEnabled(true)
                if #available(macOS 14.0, *) {
                    // Keep Spotify and other audio at full volume while Watson listens.
                    input.voiceProcessingOtherAudioDuckingConfiguration =
                        AVAudioVoiceProcessingOtherAudioDuckingConfiguration(enableAdvancedDucking: false, duckingLevel: .min)
                }
            } catch {
                // Counted as a failure, so the next listen doesn't rebuild the mic to try again at once.
                log("Echo cancellation unavailable: \(error.localizedDescription)")
                markVoiceProcessingFailed()
            }
        } else if input.isVoiceProcessingEnabled {
            try? input.setVoiceProcessingEnabled(false)
        }
        // AirPods as the default mic: the plain mic listens through the Mac's own instead (see builtInMicInstead), so
        // the AirPods stay in music mode and their stem presses keep pausing and skipping songs.
        if !input.isVoiceProcessingEnabled, var mic = AccessoryWatch.builtInMicInstead(), let unit = input.audioUnit {
            let st = AudioUnitSetProperty(unit, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &mic, UInt32(MemoryLayout<AudioObjectID>.size))
            log(st == noErr ? "Listening through the Mac's microphone (the default one is Bluetooth headphones)." : "Couldn't switch to the Mac's microphone (\(st)).")
        }
        // The tap must match the hardware's rate. Right after the switch to the Mac's own mic the node's output format can
        // still be the headphones' (24 kHz) while the hardware runs at 48 kHz: installTap then threw an uncaught
        // "format mismatch" and the helper crashed in a loop. Build the tap format from the hardware side.
        let hw = input.inputFormat(forBus: 0)
        let out = input.outputFormat(forBus: 0)
        let inFormat = hw.sampleRate > 0 && hw.sampleRate != out.sampleRate
            ? (AVAudioFormat(commonFormat: out.commonFormat, sampleRate: hw.sampleRate, channels: max(1, min(out.channelCount, hw.channelCount)), interleaved: out.isInterleaved) ?? out)
            : out
        guard inFormat.sampleRate > 0, inFormat.channelCount > 0 else {
            throw NSError(domain: "watson", code: 1, userInfo: [NSLocalizedDescriptionKey: "No microphone input. Check Microphone permission in System Settings."])
        }
        input.removeTap(onBus: 0)
        inputConverter = AVAudioConverter(from: inFormat, to: recFormat)
        if inFormat.channelCount > 1 { inputConverter?.channelMap = [0] }
        input.installTap(onBus: 0, bufferSize: 1024, format: inFormat) { [weak self] buffer, _ in
            self?.handleInput(buffer)
        }
        engine.prepare()
        do {
            try engine.start()
        } catch {
            input.removeTap(onBus: 0)
            throw error
        }
        engineRunning = true
        micStartedAt = Date()
        lastBufferAt.set(Date().timeIntervalSince1970)
        log("Microphone started: \(Int(inFormat.sampleRate)) Hz, \(inFormat.channelCount) ch, echo cancellation \(input.isVoiceProcessingEnabled ? "on" : "off")")
        reportEcho()
        AccessoryWatch.reportOutput() // headphones plugged into the jack don't change the default device
    }

    /// Echo cancellation on the mic right now (as far as the helper can tell).
    var echoOn: Bool { engineRunning && engine.inputNode.isVoiceProcessingEnabled }

    /// Tells the app when echo cancellation comes or goes (it decides whether talking over Watson can work).
    func reportEcho() {
        let on = echoOn
        if echoReported == on { return }
        if echoReported == true && !on { log("Echo cancellation is off now: only the hotkey or a click interrupts Watson.") }
        if echoReported == false && on { log("Echo cancellation is back on.") }
        echoReported = on
        emit(["ev": "mic", "echo": on])
    }

    /// Release the microphone (and the orange dot) shortly after we stop needing it.
    func scheduleEngineStop() {
        stopEngineWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, !self.listening, !self.micHeld, self.engineRunning else { return }
            if self.gate.state != .off {
                // "Hey Watson" carries on with the mic: a plain one, so other apps play at full volume again.
                if self.engine.inputNode.isVoiceProcessingEnabled {
                    self.releaseEngine()
                    do { try self.ensureEngine(idle: true) } catch { log("Mic for “Hey Watson” failed: \(error.localizedDescription)") }
                }
                return
            }
            self.releaseEngine()
        }
        stopEngineWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.0, execute: work)
    }

    // Audio thread.
    func handleInput(_ buffer: AVAudioPCMBuffer) {
        lastBufferAt.set(Date().timeIntervalSince1970)
        if gate.state != .off, !isListening.get() || gate.state == .collecting {
            if let out = convert(buffer) { gateInput(buffer, out) }
            return
        }
        guard isListening.get() else { return }
        if let ch = buffer.floatChannelData?[0] {
            let n = Int(buffer.frameLength)
            var sum: Float = 0
            for i in 0..<n { sum += ch[i] * ch[i] }
            let rms = sqrt(sum / Float(max(n, 1)))
            if !speakingNow.get() {
                let floor = noiseFloor.get()
                if rms > max(0.012, floor * 3) { voicedAt.set(Date().timeIntervalSince1970) }
                else { noiseFloor.set(floor == 0 ? rms : floor * 0.95 + rms * 0.05) }
            }
            if speakingNow.get() {
                // ~130 ms of sound well above Watson's own voice at the mic: someone is talking over it.
                let floor = echoFloor.get()
                let loud = rms > max(0.03, floor * 2.5) ? loudFrames.get() + 1 : 0
                loudFrames.set(loud)
                if loud >= 6 { voiceAt.set(Date().timeIntervalSince1970) }
                // The floor follows the playback slowly and isn't pulled up by the user's voice.
                if loud == 0 { echoFloor.set(floor == 0 ? rms : floor * 0.97 + rms * 0.03) }
                if loud == 6 && engine.inputNode.isVoiceProcessingEnabled { DispatchQueue.main.async { [weak self] in self?.duck() } }
            }
            let now = Date().timeIntervalSince1970
            if !wakeOnly.get() && now - lastLevelEmit.get() > 0.05 {
                lastLevelEmit.set(now)
                let bands = voiceBands?.bands(ch, count: n, sampleRate: buffer.format.sampleRate) ?? []
                emit(["ev": "level", "value": min(1.0, Double(rms) * 12), "bands": bands])
            }
        }
        guard let req = request.get(), let out = convert(buffer) else { return }
        if out.frameLength > 0 {
            req.append(out)
            altRequest.get()?.append(out)
        }
    }

    /// One input buffer in the recognizer's format (16 kHz mono). Audio thread.
    func convert(_ buffer: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
        guard let conv = inputConverter else { return nil }
        let ratio = recFormat.sampleRate / buffer.format.sampleRate
        let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 64
        guard let out = AVAudioPCMBuffer(pcmFormat: recFormat, frameCapacity: capacity) else { return nil }
        var fed = false
        var err: NSError?
        conv.convert(to: out, error: &err) { _, status in
            if fed { status.pointee = .noDataNow; return nil }
            fed = true
            status.pointee = .haveData
            return buffer
        }
        if let err {
            if !convErrorLogged { convErrorLogged = true; log("Audio conversion failed: \(err.localizedDescription)") }
            return nil
        }
        return out
    }

    // MARK: "Hey Watson" behind a voice gate
    // Speech recognition for the wake phrase runs only while someone is talking: the mic stays on, a cheap
    // energy check (a slow noise floor, a voice well above it) opens a recognition session, and the last
    // ~0.6 s before it opened is fed in first, so "Hey" isn't lost. Quiet for 2 s without the phrase: the
    // session ends and the gate waits again. (After Coucou's EnergyVAD + wake spotter, MIT.)

    final class Gate {
        enum State { case off, armed, collecting }
        let lock = NSLock()
        var state: State = .off
        var ring: [AVAudioPCMBuffer] = []
        var frames: AVAudioFrameCount = 0
        var floor: Float = 0
        var loud = 0
        var calibrated = 0
    }
    let gate = Gate()
    /// A song is playing (`wake.music`): the music would hide a voice from the gate (it learns the music as the room's
    /// floor, and a voice is never 5× louder than a song), so "Hey Watson" recognition stays open the whole time instead.
    var gateBypass = false

    /// Audio thread: keep the last ~0.6 s, and open recognition when a voice starts.
    func gateInput(_ raw: AVAudioPCMBuffer, _ out: AVAudioPCMBuffer) {
        guard let ch = raw.floatChannelData?[0] else { return }
        let n = Int(raw.frameLength)
        var sum: Float = 0
        for i in 0..<n { sum += ch[i] * ch[i] }
        let rms = sqrt(sum / Float(max(n, 1)))
        gate.lock.lock()
        defer { gate.lock.unlock() }
        gate.ring.append(out)
        gate.frames += out.frameLength
        while gate.frames > 9_600, gate.ring.count > 1 { gate.frames -= gate.ring.removeFirst().frameLength }
        guard gate.state == .armed else { return }
        if gateBypass {
            gate.state = .collecting
            DispatchQueue.main.async { [weak self] in self?.openFromGate() }
            return
        }
        // About half a second to learn the room before anything counts.
        if gate.calibrated < 20 {
            gate.calibrated += 1
            gate.floor = gate.floor == 0 ? rms : gate.floor * 0.9 + rms * 0.1
            return
        }
        if rms > max(0.008, gate.floor * 5) {
            gate.loud += 1
            if gate.loud >= 2 {
                gate.state = .collecting
                DispatchQueue.main.async { [weak self] in self?.openFromGate() }
            }
        } else {
            gate.loud = 0
            gate.floor = gate.floor * 0.97 + rms * 0.03
        }
    }

    func armGate() {
        gate.lock.lock()
        gate.state = .armed
        gate.loud = 0
        gate.lock.unlock()
        do { try ensureEngine(idle: true) } catch { log("Mic for “Hey Watson” failed: \(error.localizedDescription)") }
    }

    func disarmGate() {
        gate.lock.lock()
        gate.state = .off
        gate.ring.removeAll()
        gate.frames = 0
        gate.calibrated = 0
        gate.lock.unlock()
        gateQuiet?.invalidate()
        gateQuiet = nil
    }

    var gateQuiet: Timer?

    /// Main thread: a voice started. A wake session opens and gets what was heard just before.
    func openFromGate() {
        guard wakeWanted, gate.state == .collecting, !listening, !Rest.resting else { return disarmGate() }
        do { try startListening(silence: nil, wake: true) } catch {
            disarmGate()
            emit(["ev": "error", "message": error.localizedDescription])
            return
        }
        gate.lock.lock()
        if let req = request.get() { for b in gate.ring { req.append(b) } }
        gate.ring.removeAll()
        gate.frames = 0
        gate.state = .off
        gate.lock.unlock()
        voicedAt.set(Date().timeIntervalSince1970)
        let sid = session
        gateQuiet?.invalidate()
        gateQuiet = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
            guard let self else { return }
            guard sid == self.session, self.wakeMode else { self.gateQuiet?.invalidate(); self.gateQuiet = nil; return }
            if !self.gateBypass && Date().timeIntervalSince1970 - self.voicedAt.get() > 2.0 { self.restartWake(sid) }
        }
    }

    // MARK: Recognition

    func startListening(silence: Double?, wake: Bool = false, punctuation: Bool = true, echo: Bool = true) throws {
        if !wake { disarmGate() }
        endRecognition(cancel: true)
        try checkPermissions()
        if let silence { silenceSeconds = silence }
        if recognizer == nil || recognizer?.locale.identifier != locale {
            recognizer = SFSpeechRecognizer(locale: Locale(identifier: locale))
        }
        guard let recognizer, recognizer.isAvailable else {
            throw NSError(domain: "watson", code: 2, userInfo: [NSLocalizedDescriptionKey: "Speech recognition isn't available for \(locale). Check Speech Recognition permission and Siri language."])
        }
        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        if recognizer.supportsOnDeviceRecognition { req.requiresOnDeviceRecognition = true }
        // Typing into another app: only spoken punctuation ("comma", "period") counts, handled by the app.
        if #available(macOS 13.0, *) { req.addsPunctuation = punctuation }
        let names = Array(Set(["Watson", "Claude", "ChatGPT", "Grok", "Gemini", "Spotify", "Cowork"] + vocabulary))
        // Whole phrases help more than single words ("and Grok" was once heard as nothing).
        let phrases = names.filter { $0 != "Watson" && $0 != "Spotify" }.flatMap { ["ask \($0)", "and \($0)"] }
        // Names first: they matter most and the phrases can be cut. Dictation's language model suits requests.
        req.contextualStrings = Array((names + phrases).prefix(100))
        if !wake { req.taskHint = .dictation }
        if wake {
            // Never stream the room to a server: the wake phrase is listened for on this Mac only.
            guard recognizer.supportsOnDeviceRecognition else {
                throw NSError(domain: "watson", code: 3, userInfo: [NSLocalizedDescriptionKey: "\"Hey Watson\" needs on-device speech recognition for \(locale). Turn on Siri once (System Settings → Siri) so macOS downloads it."])
            }
            req.contextualStrings = ["Hey Watson", "Hi Watson", "Okay Watson", "Watson"] + Voice.agentNames.map { "Hey " + $0.capitalized }
            req.addsPunctuation = false
        }
        // A new listen (not one carrying straight on from the last): echo cancellation may be tried again.
        // "Hey Watson" keeps the mic running between its sessions, so a retry that is due rebuilds the
        // mic then (only while Watson is idle, never in the middle of a conversation).
        // ("Hey Watson" itself never uses echo cancellation: see ensureEngine.)
        if vpFailedAt != nil && !wake { vpRetryArmed = true }
        // Echo cancellation only when Watson may talk while you do (live talk): a plain request starts on the mic that's
        // already running (for "Hey Watson"), with no ~1.5 s rebuild that lost your first words.
        try ensureEngine(idle: wake || !echo)
        session += 1
        let sid = session
        lastText = ""
        heardKept = ""
        heardSegment = ""
        lastChange = Date()
        wakePrefix = ""
        stopping = false
        voicedAt.set(0)
        request.set(req)
        altText = ""
        altFinal = nil
        altConfidence = 0
        mainFinal = nil
        mainConfidence = 0
        settling = false
        task = recognizer.recognitionTask(with: req) { [weak self] result, error in
            let text = result?.bestTranscription.formattedString
            let isFinal = result?.isFinal ?? false
            let message = error?.localizedDescription
            let conf = Voice.confidence(result)
            DispatchQueue.main.async {
                if isFinal, let self, sid == self.session { self.mainConfidence = conf }
                self?.onResult(sid, text: text, isFinal: isFinal, error: message)
            }
        }
        if !wake, !altLocale.isEmpty, altLocale != locale { startAlt(sid, punctuation: punctuation) }
        listening = true
        isListening.set(true)
        lastBufferAt.set(Date().timeIntervalSince1970)
        micWatchdog?.invalidate()
        micWatchdog = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in self?.checkMicAlive() }
        wakeMode = wake
        wakeOnly.set(wake)
        endpointTimer?.invalidate()
        wakeTimer?.invalidate()
        if wake {
            // Recognition sessions don't last forever: start a fresh one now and then.
            wakeTimer = Timer.scheduledTimer(withTimeInterval: 50, repeats: false) { [weak self] _ in self?.restartWake(sid) }
            return
        }
        endpointTimer = Timer.scheduledTimer(withTimeInterval: 0.15, repeats: true) { [weak self] _ in self?.checkEndpoint() }
        emit(["ev": "listening", "session": sid])
    }

    func startWake() {
        wakeWanted = true
        if listening { return } // a real listen (or the wake session itself) is already running
        // Nobody to hear (screen locked or asleep) or Low Power Mode: "Hey Watson" rests; `Rest` starts it
        // again when that ends. (Coucou's voice engine pauses its wake word the same way.)
        if Rest.resting { return }
        // A recognizer that fails at once would otherwise restart every 0.3 s forever.
        let now = Date()
        wakeStarts = wakeStarts.filter { now.timeIntervalSince($0) < 20 } + [now]
        if wakeStarts.count > 12 { // the gate opens at most every ~2.5 s, so only failures get here
            wakeWanted = false
            log("“Hey Watson” keeps failing to start; pausing it.")
            return
        }
        armGate()
    }

    func restartWake(_ sid: Int) {
        guard sid == session, wakeMode else { return }
        endRecognition(cancel: true)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
            guard let self, self.wakeWanted else { return } // turned off in the meantime
            self.startWake()
        }
    }

    /// Personal agents' names that also wake ("Hey Claude", "Hey Duet"; `wake.start {names}`), lower-case, longest first.
    static var agentNames: [String] = []
    static var wakePhrase = buildWake([])
    static func buildWake(_ names: [String]) -> NSRegularExpression {
        let words = ["watson", "wattson", "watsen", "watts on"] + names
        let alts = words.map { NSRegularExpression.escapedPattern(for: $0).replacingOccurrences(of: " ", with: "[ ,]+") }.joined(separator: "|")
        return try! NSRegularExpression(pattern: "\\b(hey|hi|okay|ok|hello)[ ,]+(\(alts))\\b", options: [.caseInsensitive])
    }
    static func setAgentNames(_ names: [String]) {
        let clean = names.map { $0.lowercased().trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty && $0.count <= 30 }
        let sorted = Array(Set(clean)).sorted { $0.count > $1.count }
        if sorted == agentNames { return }
        agentNames = sorted
        wakePhrase = buildWake(sorted)
    }
    /// Which agent the last wake phrase named ("claude duet"); empty = Watson.
    static func wakeName(_ text: String) -> String {
        guard let last = wakePhrase.matches(in: text, range: NSRange(text.startIndex..., in: text)).last,
              let r = Range(last.range(at: 2), in: text) else { return "" }
        let said = text[r].lowercased().replacingOccurrences(of: ",", with: " ").split(separator: " ").joined(separator: " ")
        return agentNames.contains(said) ? said : ""
    }

    func onWakeResult(_ sid: Int, text: String?, isFinal: Bool, error: String?) {
        // Watson's own voice saying its name must not wake it.
        if let text, !isSpeaking, !isFinal, error == nil, let m = Voice.lastWakeMatch(text) {
            // "Hey Watson, what's the weather" in one breath: the same recognition carries straight on as
            // the request (no restart that would lose the words said meanwhile). Words before the wake
            // phrase are dropped; the app adopts this session. (Coucou's wake spotter works the same way.)
            wakeMode = false
            wakeOnly.set(false)
            wakeTimer?.invalidate()
            wakeTimer = nil
            silenceSeconds = 1.1
            wakePrefix = String(text[..<m.upperBound])
            lastText = Voice.afterWake(text, prefix: wakePrefix)
            lastChange = Date()
            endpointTimer = Timer.scheduledTimer(withTimeInterval: 0.15, repeats: true) { [weak self] _ in self?.checkEndpoint() }
            emit(["ev": "wake", "continued": true, "session": sid, "name": Voice.wakeName(text)])
            emit(["ev": "listening", "session": sid])
            if !lastText.isEmpty { emit(["ev": "partial", "text": lastText, "session": sid]) }
            return
        }
        if let text, !isSpeaking, Voice.wakePhrase.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil {
            endRecognition(cancel: true)
            emit(["ev": "wake", "name": Voice.wakeName(text)])
            return
        }
        if isFinal || error != nil { restartWake(sid) }
    }

    /// The end of the last "hey Watson" in the words heard so far.
    static func lastWakeMatch(_ text: String) -> Range<String.Index>? {
        let all = wakePhrase.matches(in: text, range: NSRange(text.startIndex..., in: text))
        guard let last = all.last else { return nil }
        return Range(last.range, in: text)
    }

    /// A rewritten "Hey Watson" as two lower-case words: "he wasn't", "hey what's on", "a watson".
    static let wakeLike = try! NSRegularExpression(pattern: "^(hey|hi|okay|ok|hello|he|hay|a) (watson|watsons|watsen|wattson|what'?son|wasn'?t|watts|what's|walton)$")

    /// The request after the wake phrase ("Hey Watson, what's the weather" → "What's the weather").
    static func afterWake(_ text: String, prefix: String) -> String {
        var rest: String
        if text.hasPrefix(prefix) { rest = String(text.dropFirst(prefix.count)) }
        else if let m = lastWakeMatch(text) { rest = String(text[m.upperBound...]) }
        else {
            // The recognizer rewrote the wake words ("Hey Watson" → "He wasn't"), or started over without them. The
            // prefix can hold more than the wake words (music or talk heard before "Hey Watson"): dropping as many
            // words as the whole prefix had once cut "Play … on Spotify please" down to "Spotify please".
            let words = text.split(separator: " ", omittingEmptySubsequences: true).map(String.init)
            let before = heardWords(prefix)
            let lower = words.map { heardWords($0).joined(separator: " ") }
            // A wake-like pair ("he wasn't", "hey what's on") no further in than the prefix reached: the request follows it.
            var cut = -1
            if !before.isEmpty {
                for i in 0..<min(words.count, before.count + 1) {
                    let pair = i + 1 < words.count ? lower[i] + " " + lower[i + 1] : lower[i]
                    if wakeLike.firstMatch(in: pair, range: NSRange(pair.startIndex..., in: pair)) != nil {
                        cut = min(words.count, i + 2)
                        break
                    }
                }
            }
            if cut < 0 {
                // Otherwise drop only the opening words that are the same as what came before the wake phrase (an
                // unchanged guess); a guess that shares none is new words after a pause: all of it is the request.
                var same = 0
                while same < words.count, same < before.count, lower[same] == before[same] { same += 1 }
                cut = same
            }
            rest = words.dropFirst(cut).joined(separator: " ")
        }
        rest = rest.trimmingCharacters(in: CharacterSet.whitespaces.union(CharacterSet(charactersIn: ",.!?")))
        return rest.prefix(1).uppercased() + rest.dropFirst()
    }

    /// Lower Watson's voice the moment the user starts talking over it; restore it if no words follow.
    func duck() {
        guard isSpeaking, duckedAt == nil else { return }
        duckedAt = Date()
        outEngine.mainMixerNode.outputVolume = 0.18
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.4) { [weak self] in
            guard let self, let at = self.duckedAt, Date().timeIntervalSince(at) >= 1.35 else { return }
            self.unduck()
        }
    }

    func unduck() {
        duckedAt = nil
        loudFrames.set(0)
        outEngine.mainMixerNode.outputVolume = 1
    }

    func onResult(_ sid: Int, text raw: String?, isFinal: Bool, error: String?) {
        guard sid == session, listening else { return }
        if settling {
            if isFinal || error != nil {
                mainFinal = raw ?? lastText
                // An error instead of a final (no score): treat the main language as fairly sure, so a stray second
                // result doesn't win by default.
                if !isFinal { mainConfidence = max(mainConfidence, 0.5) }
                settleIfReady(sid)
            }
            return
        }
        if wakeMode { return onWakeResult(sid, text: raw, isFinal: isFinal, error: error) }
        // A request that started with "Hey Watson": only the words after it.
        let segment = raw.map { wakePrefix.isEmpty ? $0 : Voice.afterWake($0, prefix: wakePrefix) }
        // The whole request so far, not only the part since the recognizer last started over.
        var text = segment
        if let seg = segment, !seg.isEmpty {
            if !heardSegment.isEmpty && Voice.startedOver(heardSegment, seg) {
                heardKept = Voice.joinHeard(heardKept, heardSegment)
                log("recognizer started over after a pause; earlier words kept")
            }
            heardSegment = seg
            text = Voice.joinHeard(heardKept, seg)
        }
        if let text, !text.isEmpty, text != lastText {
            lastText = text
            lastChange = Date()
            if isSpeaking {
                // Heard while Watson talks: maybe the user talking over it, maybe Watson's own voice. The
                // app decides (it knows what is being said) and stops the voice itself; `voice` says
                // whether a voice louder than the playback was heard just now.
                let voice = Date().timeIntervalSince1970 - voiceAt.get() < 1.5
                emit(["ev": "partial", "text": text, "session": sid, "speaking": true, "voice": voice, "echo": echoOn])
            } else {
                emit(["ev": "partial", "text": text, "session": sid])
            }
        }
        if isFinal || error != nil {
            if !lastText.isEmpty { finish(sid) } else if stopping {
                // Let go with nothing said: ends quietly, as before.
                endRecognition(cancel: true)
            } else if error != nil {
                // "No speech detected" and friends. While Watson talks this also ends the talk-over
                // listen; the app starts a fresh one afterwards instead of keeping a dead session.
                endRecognition(cancel: true)
                emit(["ev": "nospeech", "session": sid])
            }
        }
    }

    func checkEndpoint() {
        guard listening, !stopping, !lastText.isEmpty, !isSpeaking else { return }
        let quiet = Date().timeIntervalSince(lastChange)
        let pause = Voice.pauseNeeded(after: lastText, base: silenceSeconds)
        guard quiet >= pause else { return }
        // Still making sound (an "ummm", a word not recognized yet): wait, but never more than 2 s
        // longer (a fan or music in the room mustn't hold the turn open).
        let voicedRecently = Date().timeIntervalSince1970 - voicedAt.get() < 0.5
        if voicedRecently && quiet < pause + 2.0 { return }
        finish(session)
    }

    /// Let go of the key / Send: the mic keeps running a moment (the last word is often still being
    /// said), then the audio ends and recognition's final result is used, not the last partial (which
    /// often lacks the last word). Capped, so letting go never hangs. (From Coucou's FlowDictation.)
    static let stopTail = 0.35
    static let finalWait = 1.2

    func stopGracefully() {
        guard listening, !wakeMode else { return endRecognition(cancel: true) }
        guard !stopping else { return }
        stopping = true
        endpointTimer?.invalidate()
        endpointTimer = nil
        let sid = session
        DispatchQueue.main.asyncAfter(deadline: .now() + Voice.stopTail) { [weak self] in
            guard let self, sid == self.session, self.listening else { return }
            self.request.get()?.endAudio()
            self.request.set(nil) // the audio thread stops feeding it
            DispatchQueue.main.asyncAfter(deadline: .now() + Voice.finalWait) { [weak self] in
                guard let self, sid == self.session, self.listening else { return }
                // Nothing heard: say so (the app waited for a final that never came and stayed in "Listening…").
                if self.lastText.isEmpty {
                    self.endRecognition(cancel: true)
                    emit(["ev": "nospeech", "session": sid])
                } else { self.finish(sid) }
            }
        }
    }

    /// Words a thought rarely ends on: after them, a pause usually means "still thinking".
    static let unfinished: Set<String> = [
        "and", "but", "or", "so", "because", "cause", "then", "also", "plus", "like", "um", "uh", "er", "hmm", "erm",
        "the", "a", "an", "to", "of", "for", "with", "from", "about", "into", "in", "on", "at", "by", "my", "your",
        "our", "their", "his", "her", "its", "this", "that", "these", "those", "is", "are", "was", "were", "be",
        "if", "when", "where", "what", "which", "who", "how", "why", "i", "i'm", "we", "you", "it", "can", "could",
        "would", "should", "will", "do", "does", "did", "maybe", "just", "some", "any", "more", "than", "as",
        // Words that need what comes next ("…without closing", then a breath, then "my Chrome tabs").
        "without", "except", "while", "until", "before", "after", "not", "don't", "no", "between", "through", "over",
        "under", "all", "every", "each", "want", "need", "make", "keep", "get", "closing", "opening", "quitting",
        "turning", "using", "keeping", "losing", "changing", "moving", "deleting", "stopping", "making", "getting",
    ]

    static func heardWords(_ t: String) -> [String] {
        let keep = CharacterSet.letters.union(.decimalDigits).union(CharacterSet(charactersIn: "'"))
        let cleaned = String(t.lowercased().unicodeScalars.map { keep.contains($0) ? Character($0) : " " })
        return cleaned.split(separator: " ").map(String.init)
    }

    static func endsSentence(_ t: String) -> Bool {
        guard let c = t.trimmingCharacters(in: .whitespaces).last else { return false }
        return c == "." || c == "!" || c == "?"
    }

    /// True when `next` is the recognizer starting over with new words, not a revision of `prev`.
    static func startedOver(_ prev: String, _ next: String) -> Bool {
        let a = heardWords(prev), b = heardWords(next)
        if a.isEmpty || b.isEmpty || (a.count < 2 && !endsSentence(prev)) { return false }
        if b[0] == a[0] { return false }
        let inA = Set(a)
        let overlap = Double(b.filter { inA.contains($0) }.count) / Double(b.count)
        if b.count >= a.count { return endsSentence(prev) && overlap == 0 }
        return b.count * 2 <= a.count || overlap < 0.5
    }

    static func joinHeard(_ a: String, _ b: String) -> String {
        let x = a.trimmingCharacters(in: .whitespaces), y = b.trimmingCharacters(in: .whitespaces)
        if x.isEmpty { return y }
        if y.isEmpty { return x }
        if endsSentence(x), let f = y.first, f.isLowercase { return x + " " + f.uppercased() + y.dropFirst() }
        return x + " " + y
    }

    /// How long a pause ends the user's turn: longer when the words so far sound unfinished.
    static func pauseNeeded(after text: String, base: Double) -> Double {
        let t = text.trimmingCharacters(in: .whitespaces)
        let last = t.lowercased().components(separatedBy: CharacterSet.letters.union(CharacterSet(charactersIn: "'")).inverted).filter { !$0.isEmpty }.last ?? ""
        let wordCount = t.split(separator: " ").count
        if t.hasSuffix(",") || t.hasSuffix("…") || t.hasSuffix("...") || unfinished.contains(last) { return max(base * 2.2, 2.6) }
        // A "?" is the recognizer's guess at a pause, often mid-sentence ("…without closing?" then "my Chrome tabs"):
        // it never shortens the wait.
        if wordCount <= 2 { return max(base, 1.5) } // "Hey Watson", "Okay": often more is coming
        return base
    }

    /// The second-language recognizer for this listen (on device when it can be). Nothing happens if it isn't available.
    func startAlt(_ sid: Int, punctuation: Bool) {
        if altRecognizer?.locale.identifier != altLocale { altRecognizer = SFSpeechRecognizer(locale: Locale(identifier: altLocale)) }
        guard let ar = altRecognizer, ar.isAvailable else { return }
        let areq = SFSpeechAudioBufferRecognitionRequest()
        areq.shouldReportPartialResults = true
        if ar.supportsOnDeviceRecognition { areq.requiresOnDeviceRecognition = true }
        if #available(macOS 13.0, *) { areq.addsPunctuation = punctuation }
        altRequest.set(areq)
        altTask = ar.recognitionTask(with: areq) { [weak self] result, _ in
            let t = result?.bestTranscription.formattedString
            let fin = result?.isFinal ?? false
            let conf = Voice.confidence(result)
            DispatchQueue.main.async {
                guard let self, sid == self.session else { return }
                if let t, !t.isEmpty { self.altText = t }
                if fin {
                    self.altFinal = t ?? self.altText
                    self.altConfidence = conf
                    self.settleIfReady(sid)
                }
            }
        }
    }

    func settleIfReady(_ sid: Int) {
        if settling, mainFinal != nil, altFinal != nil { settle(sid) }
    }

    /// Both recognizers are done (or 0.8 s passed): the words of the one more sure of itself are the request.
    func settle(_ sid: Int) {
        guard sid == session, listening, settling else { return }
        settling = false
        let alt = altFinal ?? altText
        let main = lastText
        // The second language wins only when clearly surer (and, without the main final, quite sure on its own).
        let useAlt = !alt.isEmpty && (mainFinal != nil ? altConfidence > mainConfidence + 0.08 : altConfidence > 0.6)
        endRecognition(cancel: true)
        if useAlt { log("heard in \(altLocale)") }
        emit(["ev": "final", "text": useAlt ? alt : main, "session": sid, "lang": useAlt ? altLocale : locale])
    }

    func finish(_ sid: Int) {
        if settling { return }
        if altTask != nil {
            // Two languages: end both recognizers' audio and wait for their final words to compare.
            settling = true
            endpointTimer?.invalidate()
            endpointTimer = nil
            request.get()?.endAudio()
            altRequest.get()?.endAudio()
            request.set(nil)
            altRequest.set(nil)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak self] in self?.settle(sid) }
            return
        }
        let text = lastText
        endRecognition(cancel: true)
        emit(["ev": "final", "text": text, "session": sid])
    }

    func endRecognition(cancel: Bool) {
        endpointTimer?.invalidate()
        endpointTimer = nil
        wakeTimer?.invalidate()
        wakeTimer = nil
        micWatchdog?.invalidate()
        micWatchdog = nil
        wakeMode = false
        wakeOnly.set(false)
        stopping = false
        if let req = request.get() { req.endAudio() }
        request.set(nil)
        if cancel { task?.cancel() } else { task?.finish() }
        task = nil
        altRequest.get()?.endAudio()
        altRequest.set(nil)
        altTask?.cancel()
        altTask = nil
        settling = false
        listening = false
        isListening.set(false)
        scheduleEngineStop()
    }

    func words(_ s: String) -> [String] {
        s.lowercased()
            .components(separatedBy: CharacterSet.alphanumerics.inverted)
            .filter { $0.count > 1 }
    }

    // MARK: Speaking

    /// How human a voice sounds: Siri's natural voices, then Premium, then Enhanced. Novelty and
    /// old robotic voices only if nothing else exists.
    static func naturalness(_ v: AVSpeechSynthesisVoice) -> Int {
        let id = v.identifier
        if id.contains("speech.synthesis.voice") || id.contains("eloquence") { return 0 }
        if id.contains("siri") { return 10 }
        switch v.quality {
        case .premium: return 8
        case .enhanced: return 6
        default: return id.contains("super-compact") ? 1 : 2
        }
    }

    func selectedVoice() -> AVSpeechSynthesisVoice? {
        if let voiceId, let v = AVSpeechSynthesisVoice(identifier: voiceId) { return v }
        let lang = String(locale.prefix(2))
        let candidates = AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix(lang) }
        let regional = candidates.filter { $0.language == locale.replacingOccurrences(of: "_", with: "-") }
        let pool = regional.isEmpty ? candidates : regional
        let best = { (vs: [AVSpeechSynthesisVoice]) in vs.max { Voice.naturalness($0) < Voice.naturalness($1) } }
        // A chosen gender is respected: its most natural voice, in this region if it has one, else any accent.
        let wanted: AVSpeechSynthesisVoiceGender? = gender == "male" ? .male : gender == "female" ? .female : nil
        if let wanted {
            // Novelty voices (score 0) never count, even if they're the only ones of that gender.
            let here = pool.filter { $0.gender == wanted && Voice.naturalness($0) > 0 }
            let anywhere = candidates.filter { $0.gender == wanted && Voice.naturalness($0) > 0 }
            if let v = best(here), let w = best(anywhere) { return Voice.naturalness(w) > Voice.naturalness(v) ? w : v }
            if let v = best(here) ?? best(anywhere) { return v }
        }
        return best(pool)
    }

    /// The voice for a sentence: Watson's own, unless the sentence is clearly in another language (an answer in
    /// Portuguese), then the most natural installed voice of that language, the chosen gender when it has one.
    func voiceFor(_ text: String) -> AVSpeechSynthesisVoice? {
        let mine = selectedVoice()
        let r = NLLanguageRecognizer()
        r.processString(text)
        guard text.split(separator: " ").count >= 3, let (lang, p) = r.languageHypotheses(withMaximum: 1).first, p > 0.75 else { return mine }
        let code = lang.rawValue.prefix(2)
        if let mine, mine.language.hasPrefix(String(code)) { return mine }
        let pool = AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix(String(code)) && Voice.naturalness($0) > 0 }
        let wanted: AVSpeechSynthesisVoiceGender? = gender == "male" ? .male : gender == "female" ? .female : nil
        let best = { (vs: [AVSpeechSynthesisVoice]) in vs.max { Voice.naturalness($0) < Voice.naturalness($1) } }
        return best(pool.filter { wanted == nil || $0.gender == wanted }) ?? best(pool) ?? mine
    }

    func speak(id: String, text: String) {
        queue.append((id, text, false))
        if writingUtterance == nil { writeNext() }
    }

    /// A sentence the app is turning into audio with its neural voice: it keeps its place in the queue.
    func speakAudio(id: String, text: String) {
        queue.append((id, text, true))
        if writingUtterance == nil { writeNext() }
    }

    /// The audio for a `speak.audio` item (16-bit mono PCM), or `fallback` to say it with the Apple voice.
    /// Audio for an item that's gone (stopped) is dropped.
    func audioData(id: String, pcm: Data?, sampleRate: Double, fallback: Bool) {
        guard queue.contains(where: { $0.id == id && $0.neural }) else { return }
        if !fallback, let pcm, let buf = pcmBuffer(pcm, sampleRate: sampleRate) {
            audioReady[id] = buf
        } else {
            audioFallback.insert(id)
        }
        if writingUtterance == nil && queue.first?.id == id { writeNext() }
    }

    /// 16-bit little-endian mono PCM → a buffer in the voice engine's format.
    func pcmBuffer(_ data: Data, sampleRate: Double) -> AVAudioPCMBuffer? {
        let count = data.count / 2
        guard count > 0, sampleRate >= 8000, sampleRate <= 96_000,
              let src = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: 1),
              let buf = AVAudioPCMBuffer(pcmFormat: src, frameCapacity: AVAudioFrameCount(count)),
              let out = buf.floatChannelData?[0] else { return nil }
        buf.frameLength = AVAudioFrameCount(count)
        data.withUnsafeBytes { raw in
            for i in 0..<count { out[i] = Float(Int16(littleEndian: raw.loadUnaligned(fromByteOffset: i * 2, as: Int16.self))) / 32768 }
        }
        if sampleRate == playFormat.sampleRate { return buf }
        guard let conv = AVAudioConverter(from: src, to: playFormat),
              let res = AVAudioPCMBuffer(pcmFormat: playFormat, frameCapacity: AVAudioFrameCount(Double(count) * playFormat.sampleRate / sampleRate) + 64) else { return nil }
        var fed = false
        var err: NSError?
        conv.convert(to: res, error: &err) { _, status in
            if fed { status.pointee = .endOfStream; return nil }
            fed = true
            status.pointee = .haveData
            return buf
        }
        return err == nil && res.frameLength > 0 ? res : nil
    }

    /// Couldn't start the voice engine: drop everything and still say we're done,
    /// or the app waits for speech that will never finish.
    func outputFailed(_ error: Error) {
        emit(["ev": "error", "message": "Watson couldn't play its voice: \(error.localizedDescription)"])
        queue.removeAll()
        audioReady.removeAll()
        audioFallback.removeAll()
        audioWait?.cancel()
        pending = 0
        speakingNow.set(false)
        emit(["ev": "speak.idle"])
    }

    func writeNext() {
        guard let head = queue.first else { checkIdle(); return }
        if head.neural && !audioFallback.contains(head.id) {
            guard let buf = audioReady.removeValue(forKey: head.id) else {
                // Still being made. Never wait long: after 8 s say it with the Apple voice (a sentence takes 1–2 s to make,
                // up to ~6 s while the Mac is busy, e.g. Spotify starting; switching voices mid-answer sounds robotic, and
                // 15 s of silence felt like Watson had frozen).
                if audioWaitId == head.id, let w = audioWait, !w.isCancelled { return }
                audioWait?.cancel()
                audioWaitId = head.id
                let gen = generation
                let work = DispatchWorkItem { [weak self] in
                    guard let self, gen == self.generation, self.queue.first?.id == head.id, self.audioReady[head.id] == nil else { return }
                    log("Neural audio didn't arrive in time; using the Apple voice for this sentence.")
                    self.audioFallback.insert(head.id)
                    if self.writingUtterance == nil { self.writeNext() }
                }
                audioWait = work
                DispatchQueue.main.asyncAfter(deadline: .now() + 8, execute: work)
                return
            }
            audioWait?.cancel()
            queue.removeFirst()
            do { try ensureOutput() } catch { return outputFailed(error) }
            if outEngine.isRunning && !player.isPlaying { player.play() }
            speakingNow.set(true)
            spokenText += " " + head.text
            if !announcedIds.contains(head.id) {
                announcedIds.insert(head.id)
                emit(["ev": "speak.start", "id": head.id])
            }
            pending += 1
            let gen = generation
            // .dataPlayedBack: "done" only once the last sample has been heard. The default fires when the buffer is
            // consumed, ~0.1–0.3 s early, and the mic opening / the engine stopping then clipped the sentence's end.
            player.scheduleBuffer(buf, completionCallbackType: .dataPlayedBack) { _ in
                DispatchQueue.main.async {
                    guard gen == self.generation else { return }
                    self.pending -= 1
                    self.checkIdle()
                }
            }
            // The next sentence may be ready already: queue it right behind, with no gap.
            writeNext()
            return
        }
        audioWait?.cancel()
        let item = queue.removeFirst()
        audioFallback.remove(item.id)
        do { try ensureOutput() } catch { return outputFailed(error) }
        if outEngine.isRunning && !player.isPlaying { player.play() }
        speakingNow.set(true)
        spokenText += " " + item.text
        let utterance = AVSpeechUtterance(string: item.text)
        utterance.voice = voiceFor(item.text)
        utterance.rate = rate
        utterance.prefersAssistiveTechnologySettings = false
        writingUtterance = utterance
        let gen = generation
        let id = item.id
        var converter: AVAudioConverter?
        synth.write(utterance) { [weak self] buffer in
            guard let self, let pcm = buffer as? AVAudioPCMBuffer else { return }
            if pcm.frameLength == 0 {
                DispatchQueue.main.async { self.utteranceDone(utterance, gen: gen) }
                return
            }
            if converter == nil || converter!.inputFormat != pcm.format {
                converter = AVAudioConverter(from: pcm.format, to: self.playFormat)
            }
            guard let conv = converter else { return }
            let ratio = self.playFormat.sampleRate / pcm.format.sampleRate
            let capacity = AVAudioFrameCount(Double(pcm.frameLength) * ratio) + 64
            guard let out = AVAudioPCMBuffer(pcmFormat: self.playFormat, frameCapacity: capacity) else { return }
            var fed = false
            var err: NSError?
            conv.convert(to: out, error: &err) { _, status in
                if fed { status.pointee = .noDataNow; return nil }
                fed = true
                status.pointee = .haveData
                return pcm
            }
            guard err == nil, out.frameLength > 0 else { return }
            DispatchQueue.main.async {
                guard gen == self.generation else { return }
                if !self.announcedIds.contains(id) {
                    self.announcedIds.insert(id)
                    emit(["ev": "speak.start", "id": id])
                }
                self.pending += 1
                self.player.scheduleBuffer(out, completionCallbackType: .dataPlayedBack) { _ in
                    DispatchQueue.main.async {
                        guard gen == self.generation else { return }
                        self.pending -= 1
                        self.checkIdle()
                    }
                }
            }
        }
    }

    func utteranceDone(_ utterance: AVSpeechUtterance, gen: Int) {
        guard gen == generation, writingUtterance === utterance else { return }
        writingUtterance = nil
        writeNext()
    }

    // Some macOS versions finish a write() without the empty end buffer.
    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        let gen = generation
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { self.utteranceDone(utterance, gen: gen) }
    }

    func checkIdle() {
        guard !isSpeaking else { return }
        speakingNow.set(false)
        echoFloor.set(0)
        if duckedAt != nil { unduck() }
        spokenText = ""
        announcedIds.removeAll()
        emit(["ev": "speak.idle"])
        scheduleOutputStop()
    }

    func stopSpeaking(reason: String) {
        let wasSpeaking = isSpeaking
        generation += 1
        queue.removeAll()
        audioReady.removeAll()
        audioFallback.removeAll()
        audioWait?.cancel()
        writingUtterance = nil
        pending = 0
        synth.stopSpeaking(at: .immediate)
        if player.engine != nil { player.stop() }
        speakingNow.set(false)
        if duckedAt != nil { unduck() }
        if wasSpeaking {
            spokenText = reason == "bargein" ? spokenText : ""
            announcedIds.removeAll()
            emit(["ev": "speak.idle", "stopped": true])
        }
    }

    func voices() -> [[String: Any]] {
        AVSpeechSynthesisVoice.speechVoices().map { v -> [String: Any] in
            let quality: String
            switch v.quality {
            case .premium: quality = "premium"
            case .enhanced: quality = "enhanced"
            default: quality = "default"
            }
            let gender = v.gender == .male ? "male" : v.gender == .female ? "female" : ""
            let name = v.identifier.contains("siri") ? "Siri \(v.name)" : v.name
            return ["id": v.identifier, "name": name, "language": v.language, "quality": v.identifier.contains("siri") ? "siri" : quality, "gender": gender]
        }
    }
}

// MARK: - Accessibility: drive other apps

/// Window arranging (read and move other apps' windows through Accessibility). Frames are in the global top-left
/// coordinate space Accessibility uses (the main display's top-left corner is 0,0; y grows downward).
enum Windows {
    static func frame(_ w: AXUIElement) -> CGRect? {
        var pRef: AnyObject?, sRef: AnyObject?
        var p = CGPoint.zero, sz = CGSize.zero
        guard AXUIElementCopyAttributeValue(w, kAXPositionAttribute as CFString, &pRef) == .success, let pv = pRef, AXValueGetValue(pv as! AXValue, .cgPoint, &p),
              AXUIElementCopyAttributeValue(w, kAXSizeAttribute as CFString, &sRef) == .success, let sv = sRef, AXValueGetValue(sv as! AXValue, .cgSize, &sz) else { return nil }
        return CGRect(origin: p, size: sz)
    }

    /// The displays' usable areas (without menu bar and Dock), top-left coordinates, the main display first.
    static func displays() -> [[String: Any]] {
        guard let main = NSScreen.screens.first else { return [] }
        let top = main.frame.maxY
        return NSScreen.screens.enumerated().map { i, sc in
            let v = sc.visibleFrame
            return ["index": i, "name": sc.localizedName, "x": v.minX, "y": top - v.maxY, "w": v.width, "h": v.height, "main": i == 0]
        }
    }

    /// Visible windows of regular apps (title, app, frame), front-most app first. Minimized and tiny ones are left out.
    static func list() -> [[String: Any]] {
        var out: [[String: Any]] = []
        let front = NSWorkspace.shared.frontmostApplication?.processIdentifier
        // Watson's own windows (the app, its dev build, this helper) are never listed, saved or moved.
        let own: Set<String> = ["com.watson.assistant", "com.github.Electron", Bundle.main.bundleIdentifier ?? ""]
        let apps = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular && !$0.isHidden }
            .sorted { ($0.processIdentifier == front ? 0 : 1) < ($1.processIdentifier == front ? 0 : 1) }
        for app in apps.prefix(30) {
            guard let b = app.bundleIdentifier, !own.contains(b) else { continue }
            let el = AXUIElementCreateApplication(app.processIdentifier)
            // One app that's beachballing costs half a second, not the default six (twice), for every window list.
            AXUIElementSetMessagingTimeout(el, 0.5)
            for w in AX.windows(el).prefix(8) {
                if (AX.attr(w, kAXMinimizedAttribute) as? Bool) == true { continue }
                guard let f = frame(w), f.width > 80, f.height > 60 else { continue }
                out.append(["bundleId": b, "app": app.localizedName ?? b, "title": AX.string(w, kAXTitleAttribute) ?? "", "x": f.minX, "y": f.minY, "w": f.width, "h": f.height])
            }
        }
        return out
    }

    /// Moves and sizes an app's window (its main window, or the one whose title contains `title`), then raises it.
    static func set(bundleId: String, title: String?, rect: CGRect, raise: Bool) -> Bool {
        guard let app = NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).first else { return false }
        let el = AXUIElementCreateApplication(app.processIdentifier)
        AXUIElementSetMessagingTimeout(el, 2)
        let list = AX.windows(el)
        let w = title.flatMap { t in list.first { (AX.string($0, kAXTitleAttribute) ?? "").localizedCaseInsensitiveContains(t) } } ?? AX.mainWindow(el)
        guard let win = w else { return false }
        if (AX.attr(win, kAXMinimizedAttribute) as? Bool) == true { AXUIElementSetAttributeValue(win, kAXMinimizedAttribute as CFString, kCFBooleanFalse) }
        var p = rect.origin, sz = rect.size
        // Position, size, then position again: a window moved to another display may be resized by the system first.
        if let pv = AXValueCreate(.cgPoint, &p) { AXUIElementSetAttributeValue(win, kAXPositionAttribute as CFString, pv) }
        if let sv = AXValueCreate(.cgSize, &sz) { AXUIElementSetAttributeValue(win, kAXSizeAttribute as CFString, sv) }
        if let pv = AXValueCreate(.cgPoint, &p) { AXUIElementSetAttributeValue(win, kAXPositionAttribute as CFString, pv) }
        if raise {
            AXUIElementPerformAction(win, kAXRaiseAction as CFString)
            app.activate()
        }
        return true
    }
}

enum AX {
    static func attr(_ el: AXUIElement, _ name: String) -> AnyObject? {
        var v: AnyObject?
        return AXUIElementCopyAttributeValue(el, name as CFString, &v) == .success ? v : nil
    }

    static func string(_ el: AXUIElement, _ name: String) -> String? { attr(el, name) as? String }

    static func children(_ el: AXUIElement) -> [AXUIElement] {
        (attr(el, kAXChildrenAttribute) as? [AXUIElement]) ?? []
    }

    /// An app's element for its menu bar: menus are native even in Electron and Chromium apps, so nothing is switched on
    /// in the app (the full accessibility tree costs it CPU and memory, and can turn on screen-reader modes).
    static func menuApp(_ bundleId: String) -> (NSRunningApplication, AXUIElement)? {
        guard let app = NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).first else { return nil }
        let el = AXUIElementCreateApplication(app.processIdentifier)
        AXUIElementSetMessagingTimeout(el, 1)
        return (app, el)
    }

    static func appElement(_ bundleId: String) -> (NSRunningApplication, AXUIElement)? {
        guard let app = NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).first else { return nil }
        let el = AXUIElementCreateApplication(app.processIdentifier)
        // Electron and Chromium apps only build their accessibility tree when asked.
        AXUIElementSetAttributeValue(el, "AXManualAccessibility" as CFString, kCFBooleanTrue)
        if isBrowser(bundleId) {
            AXUIElementSetAttributeValue(el, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
        }
        return (app, el)
    }

    static func isBrowser(_ bundleId: String) -> Bool {
        ["com.google.Chrome", "com.brave.Browser", "company.thebrowser.Browser", "com.microsoft.edgemac", "com.vivaldi.Vivaldi", "com.operasoftware.Opera"]
            .contains(bundleId)
    }

    static func windows(_ app: AXUIElement) -> [AXUIElement] {
        var list = (attr(app, kAXWindowsAttribute) as? [AXUIElement]) ?? []
        if list.isEmpty, let w = attr(app, kAXMainWindowAttribute) { list = [w as! AXUIElement] }
        return list
    }

    static func mainWindow(_ app: AXUIElement) -> AXUIElement? {
        if let w = attr(app, kAXMainWindowAttribute) { return (w as! AXUIElement) }
        if let w = attr(app, kAXFocusedWindowAttribute) { return (w as! AXUIElement) }
        return windows(app).first
    }

    static let inlineRoles: Set<String> = ["AXStaticText", "AXLink", "AXImage"]
    static let controlRoles: Set<String> = ["AXButton", "AXPopUpButton", "AXMenuButton", "AXCheckBox", "AXRadioButton", "AXComboBox", "AXSlider", "AXMenu", "AXMenuBar", "AXMenuItem", "AXDisclosureTriangle"]

    /// Presses a menu item by path, e.g. ["Go", "Claude"]. Titles match case-insensitively.
    @discardableResult
    static func pressMenu(_ app: AXUIElement, _ path: [String]) -> Bool {
        guard path.count >= 2, let bar = attr(app, kAXMenuBarAttribute) else { return false }
        guard let top = children(bar as! AXUIElement).first(where: { (string($0, kAXTitleAttribute) ?? "").caseInsensitiveCompare(path[0]) == .orderedSame }) else { return false }
        var items = children(top).flatMap { children($0) }
        for (i, name) in path.dropFirst().enumerated() {
            guard let item = items.first(where: { (string($0, kAXTitleAttribute) ?? "").caseInsensitiveCompare(name) == .orderedSame }) else { return false }
            if i == path.count - 2 {
                if (attr(item, kAXEnabledAttribute) as? Bool) == false { return false }
                return AXUIElementPerformAction(item, kAXPressAction as CFString) == .success
            }
            items = children(item).flatMap { children($0) }
        }
        return false
    }

    /// The first enabled menu item whose title matches, anywhere in the menu bar.
    static func findMenuItem(_ app: AXUIElement, matching pattern: String) -> AXUIElement? {
        guard let bar = attr(app, kAXMenuBarAttribute) else { return nil }
        for top in children(bar as! AXUIElement) {
            for item in children(top).flatMap({ children($0) }) {
                let t = string(item, kAXTitleAttribute) ?? ""
                if t.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil, (attr(item, kAXEnabledAttribute) as? Bool) != false {
                    return item
                }
            }
        }
        return nil
    }

    /// Opens a new conversation through the app's own menu ("New Chat"), never a blind ⌘N:
    /// in some apps ⌘N means something else (in Claude's Code view it starts a coding session).
    static func startNewChat(_ app: AXUIElement, chatMenu: [String]?) -> Bool {
        if let chatMenu, !chatMenu.isEmpty {
            if pressMenu(app, chatMenu) { usleep(900_000) } else { log("Menu \(chatMenu.joined(separator: " → ")) not found.") }
        }
        if let item = findMenuItem(app, matching: #"^new (chat|conversation|thread)\b"#) {
            return AXUIElementPerformAction(item, kAXPressAction as CFString) == .success
        }
        log("No New Chat menu item; using the open conversation.")
        return false
    }

    /// Waits for a window's message box. Chromium apps build their accessibility tree lazily,
    /// so the first look right after switching it on often finds nothing.
    static func waitForInput(_ bundleId: String, seconds: Double) -> AXUIElement? {
        let start = Date()
        while Date().timeIntervalSince(start) < seconds {
            if let pair = appElement(bundleId), let window = mainWindow(pair.1), let input = findInput(window) { return input }
            usleep(350_000)
        }
        return nil
    }

    static func focus(_ input: AXUIElement) -> Bool {
        AXUIElementSetAttributeValue(input, kAXFocusedAttribute as CFString, kCFBooleanTrue)
        usleep(150_000)
        return (attr(input, kAXFocusedAttribute) as? Bool) ?? true
    }

    /// Diagnostics: elements in a window whose value can be edited (candidate message boxes). Read-only.
    static func editables(_ window: AXUIElement) -> [[String: String]] {
        var out: [[String: String]] = []
        var visited = 0
        var webAreas = 0
        func walk(_ el: AXUIElement, depth: Int, inWeb: Bool) {
            visited += 1
            if visited > 80_000 || depth > 150 || out.count >= 30 { return }
            let role = string(el, kAXRoleAttribute) ?? ""
            let web = inWeb || role == "AXWebArea"
            if role == "AXWebArea" { webAreas += 1 }
            if ["AXTextArea", "AXTextField", "AXComboBox", "AXSearchField"].contains(role) || (role == "AXGroup" && web && (attr(el, "AXEditableAncestor") != nil) && CFEqual(attr(el, "AXEditableAncestor"), el)) {
                out.append([
                    "role": role,
                    "subrole": string(el, kAXSubroleAttribute) ?? "",
                    "placeholder": string(el, "AXPlaceholderValue") ?? "",
                    "description": string(el, kAXDescriptionAttribute) ?? "",
                    "inPage": web ? "yes" : "no",
                    "depth": String(depth),
                ])
            }
            for kid in children(el) { walk(kid, depth: depth + 1, inWeb: web) }
        }
        walk(window, depth: 0, inWeb: false)
        out.append(["summary": "visited \(visited) elements, web areas \(webAreas)"])
        return out
    }

    /// The app's menu bar: each menu with its items and their ⌘ shortcuts. Read-only.
    static func menus(_ app: AXUIElement) -> [[String: Any]] {
        guard let bar = attr(app, kAXMenuBarAttribute) else { return [] }
        return children(bar as! AXUIElement).compactMap { top -> [String: Any]? in
            let title = string(top, kAXTitleAttribute) ?? ""
            let items = children(top).flatMap { children($0) }.compactMap { item -> String? in
                let t = string(item, kAXTitleAttribute) ?? ""
                if t.isEmpty { return nil }
                let ch = string(item, "AXMenuItemCmdChar") ?? ""
                let mods = (attr(item, "AXMenuItemCmdModifiers") as? Int) ?? 0
                // Modifier bits: 1 shift, 2 option, 4 control, 8 = no command.
                var keys = ""
                if !ch.isEmpty {
                    if mods & 4 != 0 { keys += "⌃" }
                    if mods & 2 != 0 { keys += "⌥" }
                    if mods & 1 != 0 { keys += "⇧" }
                    if mods & 8 == 0 { keys += "⌘" }
                    keys += ch
                }
                return keys.isEmpty ? t : "\(t) [\(keys)]"
            }
            return ["menu": title, "items": items]
        }
    }

    /// A menu item's shortcut as shown in menus ("⇧⌘T"), or "".
    static func menuKeys(_ item: AXUIElement) -> String {
        let ch = string(item, "AXMenuItemCmdChar") ?? ""
        if ch.isEmpty { return "" }
        let mods = (attr(item, "AXMenuItemCmdModifiers") as? Int) ?? 0
        // Modifier bits: 1 shift, 2 option, 4 control, 8 = no command.
        var keys = ""
        if mods & 4 != 0 { keys += "⌃" }
        if mods & 2 != 0 { keys += "⌥" }
        if mods & 1 != 0 { keys += "⇧" }
        if mods & 8 == 0 { keys += "⌘" }
        return keys + ch
    }

    /// Every command in an app's menus as a path (["Format", "Font", "Bold"]), whether it is enabled now and its
    /// shortcut. Submenus three levels deep at most, 600 items; the Apple menu is left out. Read only.
    static func menuPaths(_ app: AXUIElement) -> [[String: Any]] {
        guard let barRef = attr(app, kAXMenuBarAttribute), CFGetTypeID(barRef) == AXUIElementGetTypeID() else { return [] }
        let bar = barRef as! AXUIElement
        var out: [[String: Any]] = []
        // A slow app gets 6 s at most (the app gives up at 10): what was read by then is returned.
        let until = Date().addingTimeInterval(6)
        func walk(_ items: [AXUIElement], _ path: [String], _ depth: Int) {
            for item in items {
                if out.count >= 600 || Date() > until { return }
                let t = (string(item, kAXTitleAttribute) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                if t.isEmpty { continue }
                let sub = children(item).flatMap { children($0) }
                if !sub.isEmpty {
                    if depth < 3 { walk(sub, path + [t], depth + 1) }
                    continue
                }
                var entry: [String: Any] = ["path": path + [t], "enabled": (attr(item, kAXEnabledAttribute) as? Bool) ?? true]
                let keys = menuKeys(item)
                if !keys.isEmpty { entry["keys"] = keys }
                out.append(entry)
            }
        }
        for (i, top) in children(bar).enumerated() where i > 0 {
            let title = (string(top, kAXTitleAttribute) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if title.isEmpty { continue }
            walk(children(top).flatMap { children($0) }, [title], 1)
        }
        return out
    }

    /// A button's visible label (title, else description).
    static func buttonLabel(_ el: AXUIElement) -> String {
        let t = (string(el, kAXTitleAttribute) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !t.isEmpty { return t }
        if let d = string(el, kAXDescriptionAttribute)?.trimmingCharacters(in: .whitespacesAndNewlines), !d.isEmpty { return d }
        // Web buttons often keep their words in a text child.
        for kid in children(el).prefix(4) where string(kid, kAXRoleAttribute) == "AXStaticText" {
            if let v = string(kid, kAXValueAttribute)?.trimmingCharacters(in: .whitespacesAndNewlines), !v.isEmpty { return v }
        }
        return ""
    }

    /// Visible text of a window as lines, whether a "Stop" button suggests the app is still generating,
    /// the labels of its buttons (an approval prompt's Allow / Deny) and whether an Open dialog is up.
    static func snapshot(_ window: AXUIElement, deadline: Date) -> (lines: [String], busy: Bool, buttons: [String], fileDialog: String?) {
        var busy = false
        var visited = 0
        var buttons: [String] = []
        var fileDialog: String?

        /// An Open / Choose panel (a sheet or dialog with Open and Cancel buttons).
        func isFilePanel(_ el: AXUIElement) -> Bool {
            var labels: [String] = []
            var n = 0
            func scan(_ e: AXUIElement, _ d: Int) {
                n += 1
                if n > 3000 || d > 25 { return }
                if string(e, kAXRoleAttribute) == "AXButton" { labels.append(buttonLabel(e).lowercased()) }
                for k in children(e) { scan(k, d + 1) }
            }
            scan(el, 0)
            return labels.contains("cancel") && labels.contains { ["open", "choose", "upload", "select"].contains($0) }
        }
        let sub = string(window, kAXSubroleAttribute) ?? ""
        if sub == "AXDialog" || sub == "AXSystemDialog", isFilePanel(window) { fileDialog = string(window, kAXTitleAttribute) ?? "Open" }

        func walk(_ el: AXUIElement, depth: Int) -> [String] {
            visited += 1
            if visited > 40_000 || depth > 90 || Date() > deadline { return [] }
            let role = string(el, kAXRoleAttribute) ?? ""
            if role == "AXSheet" {
                if fileDialog == nil, isFilePanel(el) { fileDialog = string(el, kAXTitleAttribute) ?? string(el, kAXDescriptionAttribute) ?? "Open" }
                return []
            }
            if controlRoles.contains(role) {
                let label = [string(el, kAXDescriptionAttribute), string(el, kAXTitleAttribute), string(el, kAXHelpAttribute)]
                    .compactMap { $0 }.joined(separator: " ").lowercased()
                if label.contains("stop") { busy = true }
                if role == "AXButton", buttons.count < 80, (attr(el, kAXEnabledAttribute) as? Bool) != false {
                    let b = buttonLabel(el)
                    if !b.isEmpty, b.count <= 40, buttons.last != b { buttons.append(b) }
                }
                return [] // buttons, model pickers and menus aren't part of a reply
            }
            if role == "AXTextArea" || role == "AXTextField" || role == "AXSearchField" || role == "AXToolbar" || role == "AXTabGroup" {
                return [] // skip input boxes and browser chrome
            }
            if role == "AXStaticText" {
                let v = (string(el, kAXValueAttribute) ?? string(el, kAXTitleAttribute) ?? "")
                // Claude shows "Claude is responding" while it writes; other apps say "Thinking…".
                if v.count < 60, v.range(of: #"^\w+ is (responding|thinking|writing|typing)|^(thinking|generating|searching)…?$"#, options: [.regularExpression, .caseInsensitive]) != nil {
                    busy = true
                }
                return v.isEmpty ? [] : [v]
            }
            let kids = children(el)
            if kids.isEmpty { return [] }
            let kidRoles = kids.map { string($0, kAXRoleAttribute) ?? "" }
            let allInline = kidRoles.allSatisfy { inlineRoles.contains($0) }
            var lines: [String] = []
            for kid in kids { lines.append(contentsOf: walk(kid, depth: depth + 1)) }
            if allInline && lines.count > 1 { return [lines.joined()] }
            return lines
        }

        let lines = walk(window, depth: 0)
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        return (lines, busy, buttons, fileDialog)
    }

    /// Labels of form fields that must never receive a prompt.
    static let notAChatBox = #"\b(name|age|birth(day|date)?|e-?mail|password|phone|search|url|zip)\b"#
    static let chatBox = #"\b(ask|message|chat|prompt|reply|send|type|anything|help|question|talk)\b"#

    /// The chat's message box: a multi-line text area, or a text field labelled like one.
    /// Plain form fields ("Full Name", "Age", search boxes) are never chosen.
    static func findInput(_ window: AXUIElement) -> AXUIElement? {
        var found: AXUIElement?
        var visited = 0
        func label(_ el: AXUIElement) -> String {
            [string(el, "AXPlaceholderValue"), string(el, kAXDescriptionAttribute), string(el, kAXTitleAttribute), string(el, kAXHelpAttribute)]
                .compactMap { $0 }.joined(separator: " ")
        }
        func matches(_ text: String, _ pattern: String) -> Bool { text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil }
        func walk(_ el: AXUIElement, depth: Int) {
            visited += 1
            if visited > 40_000 || depth > 90 { return }
            let role = string(el, kAXRoleAttribute) ?? ""
            if role == "AXTextArea" || (role == "AXTextField" && string(el, kAXSubroleAttribute) != "AXSearchField") {
                let l = label(el)
                let ok = !matches(l, notAChatBox) && (role == "AXTextArea" || matches(l, chatBox))
                if ok { found = el } // keep the last one: chat boxes sit at the bottom
            }
            if role == "AXToolbar" || role == "AXTabGroup" { return } // not the browser's address bar
            for kid in children(el) { walk(kid, depth: depth + 1) }
        }
        walk(window, depth: 0)
        return found
    }

    static func key(_ code: CGKeyCode, flags: CGEventFlags = []) {
        let src = CGEventSource(stateID: .hidSystemState)
        let down = CGEvent(keyboardEventSource: src, virtualKey: code, keyDown: true)
        let up = CGEvent(keyboardEventSource: src, virtualKey: code, keyDown: false)
        down?.flags = flags
        up?.flags = flags
        down?.post(tap: .cghidEventTap)
        up?.post(tap: .cghidEventTap)
    }

    static func frontmost() -> (bundleId: String, name: String)? {
        var result: (bundleId: String, name: String)?
        let read = {
            if let app = NSWorkspace.shared.frontmostApplication, let b = app.bundleIdentifier {
                result = (b, app.localizedName ?? b)
            }
        }
        if Thread.isMainThread { read() } else { DispatchQueue.main.sync(execute: read) }
        return result
    }

    static func defaultBrowser() -> String? {
        guard let url = NSWorkspace.shared.urlForApplication(toOpen: URL(string: "https://example.com")!) else { return nil }
        return Bundle(url: url)?.bundleIdentifier
    }

    static func run(_ path: String, _ args: [String]) {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: path)
        p.arguments = args
        try? p.run()
        p.waitUntilExit()
    }

    static func waitFront(_ bundleId: String, seconds: Double) throws {
        let start = Date()
        while frontmost()?.bundleId != bundleId {
            if Date().timeIntervalSince(start) > seconds {
                throw NSError(domain: "watson", code: 11, userInfo: [NSLocalizedDescriptionKey: "Couldn't bring \(bundleId) to the front."])
            }
            usleep(100_000)
        }
    }

    /// A copy of everything on the clipboard, to put back after pasting.
    static func savePasteboard() -> [NSPasteboardItem] {
        var saved: [NSPasteboardItem] = []
        let read = {
            for item in NSPasteboard.general.pasteboardItems ?? [] {
                let copy = NSPasteboardItem()
                for type in item.types { if let d = item.data(forType: type) { copy.setData(d, forType: type) } }
                saved.append(copy)
            }
        }
        if Thread.isMainThread { read() } else { DispatchQueue.main.sync(execute: read) }
        return saved
    }

    /// Puts the clipboard back a moment later, unless something else was copied meanwhile (then the
    /// user's own copy wins). From Coucou's FlowPaste (MIT, THIRD_PARTY_NOTICES.md).
    static func restorePasteboard(_ saved: [NSPasteboardItem]) {
        let ours = pasteboardCount()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) {
            let pb = NSPasteboard.general
            guard pb.changeCount == ours else { return }
            pb.clearContents()
            if !saved.isEmpty { pb.writeObjects(saved) }
            // Putting the user's own clipboard back isn't a new copy.
            ClipboardWatch.last = pb.changeCount
        }
    }

    /// Watson's own clipboard writes are marked as passing through, so clipboard managers leave them
    /// out of their history (the nspasteboard.org convention). From Coucou's FlowPaste (MIT).
    static let transientType = NSPasteboard.PasteboardType("org.nspasteboard.TransientType")
    static let autoGeneratedType = NSPasteboard.PasteboardType("org.nspasteboard.AutoGeneratedType")

    /// The key that types "v" with ⌘ held in the current keyboard layout: the same key on QWERTY and
    /// AZERTY, another one on Dvorak. Layouts with no "v" (Russian, Greek…) fall back to the QWERTY key,
    /// which macOS uses for shortcuts there. From Coucou's FlowPaste (MIT, THIRD_PARTY_NOTICES.md).
    static func vKeyCode() -> CGKeyCode {
        var code = CGKeyCode(kVK_ANSI_V)
        let find = {
            guard let source = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue(),
                  let raw = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData) else { return }
            let data = Unmanaged<CFData>.fromOpaque(raw).takeUnretainedValue() as Data
            let commandState = UInt32((cmdKey >> 8) & 0xFF)
            let found: CGKeyCode? = data.withUnsafeBytes { bytes in
                guard let layout = bytes.baseAddress?.assumingMemoryBound(to: UCKeyboardLayout.self) else { return nil }
                for k in 0..<128 {
                    var dead: UInt32 = 0
                    var length = 0
                    var chars = [UniChar](repeating: 0, count: 4)
                    let status = UCKeyTranslate(layout, UInt16(k), UInt16(kUCKeyActionDisplay), commandState,
                                                UInt32(LMGetKbdType()), OptionBits(1 << kUCKeyTranslateNoDeadKeysBit),
                                                &dead, 4, &length, &chars)
                    if status == noErr, length == 1, chars[0] == 0x76 { return CGKeyCode(k) } // "v"
                }
                return nil
            }
            if let f = found { code = f }
        }
        if Thread.isMainThread { find() } else { DispatchQueue.main.sync(execute: find) }
        return code
    }

    /// Paste through the clipboard; `restore` puts the user's clipboard back afterwards.
    static func paste(_ text: String, restore: Bool = true) {
        let saved = restore ? savePasteboard() : []
        DispatchQueue.main.sync {
            let pb = NSPasteboard.general
            pb.clearContents()
            pb.declareTypes([.string, transientType, autoGeneratedType], owner: nil)
            pb.setString(text, forType: .string)
            pb.setData(Data(), forType: transientType)
            pb.setData(Data(), forType: autoGeneratedType)
        }
        usleep(80_000)
        key(vKeyCode(), flags: .maskCommand) // Cmd+V, wherever V is on this keyboard
        usleep(450_000)
        if restore { restorePasteboard(saved) }
    }

    /// Pictures and attachment chips around a message box (its composer), to tell whether a pasted
    /// image was taken.
    static func attachmentCount(near input: AXUIElement, names: [String] = []) -> Int {
        var box = input
        for _ in 0..<5 {
            guard let up = attr(box, kAXParentAttribute) else { break }
            let parent = up as! AXUIElement
            if string(parent, kAXRoleAttribute) == "AXWebArea" || string(parent, kAXRoleAttribute) == "AXWindow" { break }
            box = parent
        }
        var n = 0
        var visited = 0
        let deadline = Date().addingTimeInterval(1.2)
        func walk(_ el: AXUIElement, depth: Int) {
            visited += 1
            if visited > 5000 || depth > 40 || Date() > deadline { return }
            let role = string(el, kAXRoleAttribute) ?? ""
            if role == "AXImage" { n += 1 }
            else if role == "AXButton" || role == "AXGroup" {
                let l = [string(el, kAXDescriptionAttribute), string(el, kAXTitleAttribute)].compactMap { $0 }.joined(separator: " ")
                if l.range(of: #"\b(remove|delete) (image|file|attachment)|\battachment|\bpasted\b|\.(png|jpe?g|tiff?|pdf|docx?|pages|txt|md|csv|xlsx?|pptx?|key|numbers|rtf)\b"#, options: [.regularExpression, .caseInsensitive]) != nil { n += 1 }
                else if !names.isEmpty, names.contains(where: { !$0.isEmpty && l.localizedCaseInsensitiveContains($0) }) { n += 1 }
            } else if role == "AXStaticText", !names.isEmpty {
                // An attachment chip that shows the file's name as text.
                let v = string(el, kAXValueAttribute) ?? ""
                if names.contains(where: { !$0.isEmpty && v.localizedCaseInsensitiveContains($0) }) { n += 1 }
            }
            for kid in children(el) { walk(kid, depth: depth + 1) }
        }
        walk(box, depth: 0)
        return n
    }

    /// Pastes a picture into the focused message box (without restoring the clipboard; the caller
    /// does). Returns whether the box seems to have taken it: a new picture or attachment showed up.
    static func pasteImage(_ jpeg: Data, near input: AXUIElement?) -> Bool {
        guard let rep = NSBitmapImageRep(data: jpeg), let png = rep.representation(using: .png, properties: [:]) else { return false }
        let before = input.map { attachmentCount(near: $0) } ?? 0
        DispatchQueue.main.sync {
            let pb = NSPasteboard.general
            pb.clearContents()
            let item = NSPasteboardItem()
            item.setData(png, forType: .png)
            if let tiff = rep.tiffRepresentation { item.setData(tiff, forType: .tiff) }
            pb.writeObjects([item])
        }
        usleep(80_000)
        key(vKeyCode(), flags: .maskCommand)
        let start = Date()
        while Date().timeIntervalSince(start) < 4 {
            usleep(400_000)
            if let input, attachmentCount(near: input) > before {
                usleep(500_000) // let the upload start before the text goes in
                return true
            }
        }
        return false
    }

    /// Pastes files (their file URLs, as Finder's Copy does) into the focused message box, then waits
    /// for chips with their names to show up near it. Returns how many seem to have been taken (the
    /// caller restores the clipboard).
    static func pasteFiles(_ paths: [String], near input: AXUIElement?) -> Int {
        let urls = paths.map { URL(fileURLWithPath: $0) }.filter { FileManager.default.fileExists(atPath: $0.path) }
        if urls.isEmpty { return 0 }
        // Names as chips show them: the whole name, or the name without its extension.
        let names = urls.flatMap { [$0.lastPathComponent, $0.deletingPathExtension().lastPathComponent] }.filter { $0.count >= 3 }
        let before = input.map { attachmentCount(near: $0, names: names) } ?? 0
        DispatchQueue.main.sync {
            let pb = NSPasteboard.general
            pb.clearContents()
            pb.writeObjects(urls as [NSURL])
        }
        usleep(80_000)
        key(vKeyCode(), flags: .maskCommand)
        let start = Date()
        var seen = 0
        while Date().timeIntervalSince(start) < 8 {
            usleep(400_000)
            guard let input else { break }
            seen = attachmentCount(near: input, names: names) - before
            if seen >= urls.count { break }
        }
        if seen > 0 { usleep(600_000) } // let the upload start before the text goes in
        return max(0, min(seen, urls.count))
    }

    /// The enabled buttons labelled exactly `label` in an app's windows (sheets included), in order.
    static func buttons(_ app: AXUIElement, label: String) -> [AXUIElement] {
        var out: [AXUIElement] = []
        var visited = 0
        func walk(_ el: AXUIElement, depth: Int) {
            visited += 1
            if visited > 40_000 || depth > 90 || out.count >= 8 { return }
            if string(el, kAXRoleAttribute) == "AXButton", (attr(el, kAXEnabledAttribute) as? Bool) != false,
               buttonLabel(el).caseInsensitiveCompare(label) == .orderedSame {
                out.append(el)
                return
            }
            for kid in children(el) { walk(kid, depth: depth + 1) }
        }
        for w in windows(app).prefix(4) { walk(w, depth: 0) }
        return out
    }

    /// Spotify without keys: after `spotify:search:<query>` opened its search, presses the first result's
    /// own Play button ("Play <name>", in page order; the player's bare "Play"/"Pause" is skipped). Up to 8 s
    /// for the results to appear. Never types anything; returns the label it pressed.
    /// Every "Play …" button Spotify shows now (labels only), so a search can tell its new results apart.
    static func spotifyPlayButtons(_ bundleId: String) -> [(AXUIElement, String)] {
        guard let pair = appElement(bundleId) else { return [] }
        var found: [(AXUIElement, String)] = []
        var visited = 0
        func walk(_ el: AXUIElement, depth: Int) {
            visited += 1
            if visited > 40_000 || depth > 90 || found.count > 80 { return }
            if string(el, kAXRoleAttribute) == "AXButton" {
                let label = buttonLabel(el)
                let lower = label.lowercased()
                if lower.hasPrefix("play ") && lower.count > 6 && !lower.hasPrefix("play next") && !lower.hasPrefix("play previous") {
                    found.append((el, label))
                }
            }
            for kid in children(el) { walk(kid, depth: depth + 1) }
        }
        for w in windows(pair.1).prefix(2) { walk(w, depth: 0) }
        return found
    }

    /// Words of a label or a request, for `playMatch` (accents dropped, lower case, split at anything but letters/digits).
    static func matchWords(_ s: String) -> [String] {
        let plain = s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil).lowercased()
        return plain.split(whereSeparator: { !($0.isLetter || $0.isNumber) }).map(String.init)
    }
    static let matchFiller: Set<String> = ["the", "a", "an", "song", "track", "album", "playlist", "by", "on", "spotify", "some", "music", "play", "please"]

    /// How much of what was asked a Play button's label covers, 0…1. Mirrors `playMatch` in src/shared/spotify.ts.
    static func playMatch(_ label: String, _ query: String) -> Double {
        var l = label
        if l.lowercased().hasPrefix("play ") { l = String(l.dropFirst(5)) }
        let have = Set(matchWords(l))
        let want = matchWords(query).filter { !matchFiller.contains($0) }
        if want.isEmpty { return 1 }
        return Double(want.filter { have.contains($0) }.count) / Double(want.count)
    }

    /// The best Play button covering at least 3/4 of the asked words, or nil (mirrors `pickPlay`).
    static func pickPlay(_ found: [(AXUIElement, String)], _ query: String) -> (AXUIElement, String)? {
        var best: (AXUIElement, String)?
        var score = 0.75 - 1e-9
        for f in found {
            let s = playMatch(f.1, query)
            if s > score { best = f; score = s }
        }
        return best
    }

    /// Plays the search result whose title matches what was asked, without bringing Spotify forward: the search opens
    /// in the background (`open -g`), the app you were using is put back in front if Spotify takes it, and only a Play
    /// button that came with the new results (or, for the same search again, one already there) and matches is pressed.
    /// Nothing matches = nothing pressed (an error, so Watson says it couldn't start).
    static func spotifySearchPlay(query: String, seconds: Double) throws -> [String: Any] {
        try requireTrust()
        let bundleId = "com.spotify.client"
        let front = NSWorkspace.shared.frontmostApplication
        let running = NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).first
        let wasRunning = running != nil
        // Spotify was out of sight (not open, or hidden): it goes back out of sight once the song is playing.
        let wasHidden = running.map { $0.isHidden } ?? true
        let before = Set(wasRunning ? spotifyPlayButtons(bundleId).map { $0.1 } : [])
        let q = query.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? query
        run("/usr/bin/open", ["-g", "spotify:search:\(q)"])
        func putBack() {
            guard let f = front, f.bundleIdentifier != bundleId,
                  NSWorkspace.shared.frontmostApplication?.bundleIdentifier == bundleId else { return }
            f.activate()
        }
        let start = Date()
        var pick: (AXUIElement, String)?
        var sawResults = false
        while Date().timeIntervalSince(start) < seconds {
            usleep(350_000)
            putBack()
            let now = spotifyPlayButtons(bundleId)
            let fresh = now.filter { !before.contains($0.1) }
            if !fresh.isEmpty { sawResults = true }
            if let m = pickPlay(fresh, query) { pick = m; break }
            // The same search again: its results were already there. After a while, look at the whole page.
            if Date().timeIntervalSince(start) > 4.5, !before.isEmpty, let m = pickPlay(now, query) { pick = m; break }
        }
        putBack()
        guard let (el, label) = pick else {
            throw fail(sawResults ? 35 : 31, sawResults ? "Spotify had nothing called that." : "Spotify's search showed no Play button.")
        }
        guard AXUIElementPerformAction(el, kAXPressAction as CFString) == .success else { throw fail(32, "Pressing Play in Spotify didn't work.") }
        usleep(300_000)
        putBack()
        if wasHidden, NSWorkspace.shared.frontmostApplication?.bundleIdentifier != bundleId {
            NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).first?.hide()
        }
        return ["pressed": label]
    }

    /// Presses the agent's own button labelled `label` (an approval the user picked in Watson), the
    /// newest one if there are several, and says whether it went away afterwards (it was taken).
    static func press(bundleId: String, label: String) throws -> [String: Any] {
        try requireTrust()
        guard let pair = appElement(bundleId) else { throw fail(30, "That app isn't open.") }
        var found = buttons(pair.1, label: label)
        if found.isEmpty { usleep(700_000); found = buttons(pair.1, label: label) }
        guard let el = found.last else { throw fail(31, "The “\(label)” button isn't on screen any more, so nothing was pressed.") }
        guard AXUIElementPerformAction(el, kAXPressAction as CFString) == .success else { throw fail(32, "Pressing “\(label)” didn't work.") }
        var gone = false
        let start = Date()
        while Date().timeIntervalSince(start) < 3 {
            usleep(400_000)
            if buttons(pair.1, label: label).count < found.count { gone = true; break }
        }
        return ["pressed": true, "gone": gone]
    }

    /// Stops an AI app that is driving the Mac (Skydive, Codex computer use…): presses its own Stop-like button,
    /// else sends Escape to that app only (never to the app in front). Returns how.
    static func stopAgent(bundleId: String) throws -> [String: Any] {
        try requireTrust()
        guard let pair = appElement(bundleId) else { throw fail(30, "That app isn't open.") }
        // Skydive first by its own panel: another "Stop" in ChatGPT could belong to a chat that's still writing.
        let openAI = bundleId.hasPrefix("com.openai.")
        if bundleId == AgentWatch.duet {
            guard let item = AgentWatch.duetStop(pair.0.processIdentifier) else { return ["how": "already"] }
            guard AXUIElementPerformAction(item, kAXPressAction as CFString) == .success else { throw fail(31, "Claude Duet didn't take the stop.") }
            return ["how": "menu", "label": "Stop Computer Use"]
        }
        if openAI, let el = AgentWatch.skydivePanels(pair.0.processIdentifier).lazy.compactMap({ AgentWatch.skydiveStopButton($0) }).first,
           AXUIElementPerformAction(el, kAXPressAction as CFString) == .success {
            return ["how": "button", "label": "Stop"]
        }
        for label in (openAI ? ["Stop Skydive"] : []) + ["Stop", "Stop task", "Stop Skydive", "Stop agent", "End", "End session", "Take over", "Take control", "Interrupt", "Cancel", "Pause"] {
            if let el = buttons(pair.1, label: label).last, AXUIElementPerformAction(el, kAXPressAction as CFString) == .success {
                return ["how": "button", "label": label]
            }
        }
        guard let app = NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).first else { throw fail(30, "That app isn't open.") }
        let src = CGEventSource(stateID: .hidSystemState)
        // Skydive stops on Escape pressed twice within a second (OpenAI's help page); the others on one.
        for i in 0..<(openAI ? 2 : 1) {
            if i > 0 { usleep(200_000) }
            CGEvent(keyboardEventSource: src, virtualKey: 53, keyDown: true)?.postToPid(app.processIdentifier)
            CGEvent(keyboardEventSource: src, virtualKey: 53, keyDown: false)?.postToPid(app.processIdentifier)
        }
        return ["how": "escape"]
    }

    /// Puts a file into the agent's open Open dialog: Go to Folder (⇧⌘G), the path, Return, then Open.
    static func fillFileDialog(bundleId: String, path: String) throws -> [String: Any] {
        try requireTrust()
        guard FileManager.default.fileExists(atPath: path) else { throw fail(33, "That file isn't there any more.") }
        guard let pair = appElement(bundleId) else { throw fail(30, "That app isn't open.") }
        let hasPanel = { () -> Bool in windows(pair.1).prefix(4).contains { snapshot($0, deadline: Date().addingTimeInterval(1.5)).fileDialog != nil } }
        guard hasPanel() else { throw fail(34, "The app's file dialog isn't open any more, so nothing was typed.") }
        run("/usr/bin/open", ["-b", bundleId])
        try waitFront(bundleId, seconds: 6)
        usleep(400_000)
        // Checked again right before each key: if the dialog went away, ⇧⌘G, the path and Return
        // would land in the app itself (its message box), and Return could send the path as a message.
        guard hasPanel() else { throw fail(34, "The app's file dialog closed, so nothing was typed.") }
        key(5, flags: [.maskCommand, .maskShift]) // ⇧⌘G
        usleep(700_000)
        paste(path)
        usleep(300_000)
        guard hasPanel() else { throw fail(34, "The app's file dialog closed, so Return wasn't pressed.") }
        key(36) // Return: go to the file
        usleep(900_000)
        guard hasPanel() else { return ["done": true] } // Return already chose it
        key(36) // Return: Open
        let start = Date()
        while Date().timeIntervalSince(start) < 4 {
            usleep(400_000)
            if !hasPanel() { return ["done": true] }
        }
        return ["done": false]
    }

    // MARK: Chats in an agent's sidebar (read-only, except ensureChat)

    /// The web pages inside a window (Chromium apps and browsers).
    static func webAreas(_ window: AXUIElement) -> [AXUIElement] {
        var out: [AXUIElement] = []
        var visited = 0
        func walk(_ el: AXUIElement, depth: Int) {
            visited += 1
            if visited > 6000 || depth > 30 || out.count >= 6 { return }
            if string(el, kAXRoleAttribute) == "AXWebArea" { out.append(el) }
            for kid in children(el) where string(kid, kAXRoleAttribute) != "AXStaticText" { walk(kid, depth: depth + 1) }
        }
        walk(window, depth: 0)
        return out
    }

    static func url(_ el: AXUIElement) -> String? {
        (attr(el, kAXURLAttribute) as? URL)?.absoluteString
    }

    /// The page that holds the content (not the app's own file:// shell).
    static func contentArea(_ window: AXUIElement) -> AXUIElement? {
        let areas = webAreas(window)
        return areas.first { (url($0) ?? "").hasPrefix("http") } ?? areas.first { !(string($0, kAXTitleAttribute) ?? "").isEmpty }
    }

    /// The page's title without the app's name ("Plan the launch - Claude" → "Plan the launch").
    static func pageTitle(_ window: AXUIElement) -> String? {
        guard let area = contentArea(window), let t = string(area, kAXTitleAttribute), !t.isEmpty else { return nil }
        return t.replacingOccurrences(of: #"\s+[-–—|]\s+(Claude( Code)?|ChatGPT|Grok|Gemini|Perplexity|Copilot)$"#, with: "", options: [.regularExpression, .caseInsensitive])
    }

    /// Sidebar and navigation entries that aren't chats.
    static let notAChat = #"^(new( chat| conversation| session| thread)?|chats|projects|artifacts|code|search|settings|recents|starred|pinned|scheduled|plugins|view all|see all|show more|all chats|library|explore( gpts)?|gpts|upgrade.*|help|home|discover|spaces|images|tasks)$"#

    struct ChatEntry { let title: String; let current: Bool; let el: AXUIElement }

    /// The chats listed in a window's sidebar (links inside a navigation or sidebar landmark), the open
    /// one, and the app's mode switch if it has one (the Claude app: "Claude" or "Code").
    static func readChats(_ window: AXUIElement) -> (current: String?, chats: [ChatEntry], mode: String?) {
        var chats: [ChatEntry] = []
        var mode: String?
        var visited = 0
        let deadline = Date().addingTimeInterval(2.5)
        func firstText(_ el: AXUIElement, depth: Int) -> String? {
            if depth > 4 { return nil }
            for kid in children(el) {
                if string(kid, kAXRoleAttribute) == "AXStaticText", let v = string(kid, kAXValueAttribute), !v.trimmingCharacters(in: .whitespaces).isEmpty { return v }
                if let t = firstText(kid, depth: depth + 1) { return t }
            }
            return nil
        }
        func walk(_ el: AXUIElement, depth: Int, side: Bool) {
            visited += 1
            if visited > 30_000 || depth > 80 || chats.count >= 40 || Date() > deadline { return }
            let role = string(el, kAXRoleAttribute) ?? ""
            let sub = string(el, kAXSubroleAttribute) ?? ""
            if sub == "AXLandmarkMain" && !side { return } // the conversation itself: not needed, and long
            let inSide = side || sub == "AXLandmarkComplementary" || sub == "AXLandmarkNavigation"
            if role == "AXRadioGroup", (string(el, kAXTitleAttribute) ?? string(el, kAXDescriptionAttribute) ?? "").lowercased() == "mode" {
                for r in children(el) where (attr(r, kAXValueAttribute) as? Bool) == true {
                    mode = string(r, kAXTitleAttribute) ?? string(r, kAXDescriptionAttribute)
                }
            }
            if inSide && role == "AXLink" {
                let title = (firstText(el, depth: 0) ?? string(el, kAXTitleAttribute) ?? string(el, kAXDescriptionAttribute) ?? "")
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                let current = ["page", "true", "location"].contains((string(el, "AXARIACurrent") ?? "").lowercased())
                if !title.isEmpty, title.count <= 160, title.range(of: notAChat, options: [.regularExpression, .caseInsensitive]) == nil,
                   !chats.contains(where: { $0.title == title }) {
                    chats.append(ChatEntry(title: title, current: current, el: el))
                }
                return
            }
            if role == "AXTextArea" || role == "AXTextField" { return }
            for kid in children(el) { walk(kid, depth: depth + 1, side: inSide) }
        }
        walk(window, depth: 0, side: false)
        return (chats.first(where: { $0.current })?.title ?? pageTitle(window), chats, mode)
    }

    /// Diagnostics (read-only): switch-like controls in a window — radio groups and their buttons, tabs,
    /// pop-up buttons, and anything labelled like a mode — to learn an app's mode names. Nothing is pressed.
    static func controls(_ window: AXUIElement) -> [[String: String]] {
        var out: [[String: String]] = []
        var visited = 0
        let deadline = Date().addingTimeInterval(4)
        func walk(_ el: AXUIElement, depth: Int, path: String) {
            visited += 1
            if visited > 60_000 || depth > 120 || out.count >= 80 || Date() > deadline { return }
            let role = string(el, kAXRoleAttribute) ?? ""
            let title = string(el, kAXTitleAttribute) ?? ""
            let desc = string(el, kAXDescriptionAttribute) ?? ""
            let label = title.isEmpty ? desc : title
            let interesting = ["AXRadioGroup", "AXRadioButton", "AXTabGroup", "AXTab", "AXPopUpButton", "AXMenuButton", "AXSegmentedControl"].contains(role)
                || label.range(of: #"\b(mode|cowork|chat|code)\b"#, options: [.regularExpression, .caseInsensitive]) != nil && label.count < 60
            if interesting {
                var v = ""
                if let b = attr(el, kAXValueAttribute) as? Bool { v = b ? "true" : "false" } else if let s = string(el, kAXValueAttribute) { v = String(s.prefix(60)) }
                out.append(["role": role, "subrole": string(el, kAXSubroleAttribute) ?? "", "label": String(label.prefix(60)), "value": v, "in": path])
            }
            if role == "AXTextArea" || role == "AXTextField" || role == "AXStaticText" { return }
            let sub = string(el, kAXSubroleAttribute) ?? ""
            let here = sub.hasPrefix("AXLandmark") ? String(sub.dropFirst(10)) : path
            for kid in children(el) { walk(kid, depth: depth + 1, path: here) }
        }
        walk(window, depth: 0, path: "")
        return out
    }

    /// The app's mode switches: every radio button (or tab) in a group, with the one selected. Claude's
    /// sidebar has a "Mode" group (Claude / Code); a view can have its own switch inside (tabs).
    static func modeButtons(_ window: AXUIElement) -> [(label: String, selected: Bool, el: AXUIElement)] {
        var out: [(label: String, selected: Bool, el: AXUIElement)] = []
        var visited = 0
        let deadline = Date().addingTimeInterval(3)
        func walk(_ el: AXUIElement, depth: Int, inGroup: Bool) {
            visited += 1
            if visited > 40_000 || depth > 100 || out.count >= 24 || Date() > deadline { return }
            let role = string(el, kAXRoleAttribute) ?? ""
            let sub = string(el, kAXSubroleAttribute) ?? ""
            // A chat's own text and long lists aren't switches.
            if role == "AXTextArea" || role == "AXTextField" || role == "AXStaticText" || sub == "AXApplicationGroup" { return }
            if (role == "AXRadioButton" || role == "AXTab") && inGroup {
                let label = (string(el, kAXTitleAttribute).flatMap { $0.isEmpty ? nil : $0 } ?? string(el, kAXDescriptionAttribute) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                let on = (attr(el, kAXValueAttribute) as? Bool) == true || (attr(el, kAXSelectedAttribute) as? Bool) == true
                if !label.isEmpty && label.count <= 30 { out.append((label, on, el)) }
                return
            }
            let group = role == "AXRadioGroup" || role == "AXTabGroup" || sub == "AXTabList"
            for kid in children(el) { walk(kid, depth: depth + 1, inGroup: inGroup || group) }
        }
        walk(window, depth: 0, inGroup: false)
        return out
    }

    /// Switches the app to the mode labelled `mode` (a radio button or tab, pressed), and checks it took.
    /// Returns the modes seen and the one selected afterwards; throws (nothing else is done) if it didn't.
    static func setMode(_ bundleId: String, mode: String, seconds: Double = 5) throws -> [String: Any] {
        func read() -> [(label: String, selected: Bool, el: AXUIElement)] {
            guard let pair = appElement(bundleId), let w = mainWindow(pair.1) else { return [] }
            return modeButtons(w)
        }
        var buttons = read()
        for _ in 0..<3 where buttons.isEmpty {
            usleep(600_000)
            buttons = read()
        }
        let same = { (b: (label: String, selected: Bool, el: AXUIElement)) in b.label.caseInsensitiveCompare(mode) == .orderedSame }
        let before = buttons.first(where: { $0.selected })?.label
        if let b = buttons.first(where: same), b.selected {
            return ["mode": b.label, "before": before ?? NSNull(), "changed": false, "modes": buttons.map { $0.label }]
        }
        guard let target = buttons.first(where: same) else {
            throw fail(40, "\(mode) isn't one of the app's modes (\(buttons.map { $0.label }.joined(separator: ", ")))")
        }
        AXUIElementPerformAction(target.el, kAXPressAction as CFString)
        let start = Date()
        while Date().timeIntervalSince(start) < seconds {
            usleep(300_000)
            let now = read()
            if let b = now.first(where: same), b.selected {
                usleep(400_000) // the view finishes switching
                return ["mode": b.label, "before": before ?? NSNull(), "changed": true, "modes": now.map { $0.label }]
            }
        }
        throw fail(41, "The app didn't switch to \(mode)")
    }

    /// A place inside the app is open (Claude's "Claude Duet"): its message box is labelled with its name
    /// ("Message Claude Duet"), or the page is titled with it.
    static func inPlace(_ bundleId: String, _ place: String) -> Bool {
        guard let pair = appElement(bundleId), let w = mainWindow(pair.1) else { return false }
        let p = place.lowercased()
        if let input = findInput(w) {
            let label = [string(input, "AXPlaceholderValue"), string(input, kAXDescriptionAttribute), string(input, kAXTitleAttribute)]
                .compactMap { $0?.lowercased() }.joined(separator: " ")
            if label.range(of: "\\b\(NSRegularExpression.escapedPattern(for: p))\\b", options: .regularExpression) != nil { return true }
        }
        if let t = pageTitle(w)?.lowercased() {
            if t == p { return true }
            for sep in [" - ", " – ", " — ", " | "] where t.hasSuffix(sep + p) { return true }
        }
        return false
    }

    /// The sidebar entry (button, link, tab) that opens a place: its label is the place's name, maybe
    /// followed by a note ("Claude Duet, Preview", "Claude Duet (Beta)").
    static func placeButton(_ bundleId: String, _ place: String) -> AXUIElement? {
        guard let pair = appElement(bundleId), let w = mainWindow(pair.1) else { return nil }
        let pattern = "^\(NSRegularExpression.escapedPattern(for: place))(\\s*[,(·–-].*|\\s+(preview|beta|new))?$"
        var found: AXUIElement?
        var visited = 0
        let deadline = Date().addingTimeInterval(3)
        func walk(_ el: AXUIElement, depth: Int) {
            visited += 1
            if found != nil || visited > 40_000 || depth > 90 || Date() > deadline { return }
            let role = string(el, kAXRoleAttribute) ?? ""
            let sub = string(el, kAXSubroleAttribute) ?? ""
            if role == "AXTextArea" || role == "AXTextField" || sub == "AXApplicationGroup" || sub == "AXLandmarkMain" { return }
            if ["AXButton", "AXLink", "AXRadioButton", "AXTab"].contains(role), (attr(el, kAXEnabledAttribute) as? Bool) != false {
                let label = buttonLabel(el)
                if label.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil { found = el; return }
            }
            for kid in children(el) { walk(kid, depth: depth + 1) }
        }
        walk(w, depth: 0)
        return found
    }

    /// Opens a place inside the app (Claude Duet): the app's main view first (`view`, in its Mode switch
    /// or the Go menu), then the sidebar entry with the place's name. Checked: throws (and nothing is
    /// pasted) unless the place is really open.
    static func openPlace(_ bundleId: String, view: String?, place: String) throws {
        if inPlace(bundleId, place) { return }
        guard let pair = appElement(bundleId) else { throw fail(42, "The app isn't open, so nothing was sent.") }
        var button = placeButton(bundleId, place)
        if button == nil, let view, !view.isEmpty {
            let modes = mainWindow(pair.1).map { modeButtons($0) } ?? []
            if modes.contains(where: { $0.label.caseInsensitiveCompare(view) == .orderedSame }) {
                _ = try? setMode(bundleId, mode: view)
            } else if pressMenu(pair.1, ["Go", view]) {
                usleep(1_200_000)
            }
            // The view's sidebar fills in a moment after the switch.
            let start = Date()
            while button == nil && Date().timeIntervalSince(start) < 5 {
                usleep(400_000)
                button = placeButton(bundleId, place)
            }
        }
        if button == nil, let item = findMenuItem(pair.1, matching: #"^show sidebar$"#) {
            AXUIElementPerformAction(item, kAXPressAction as CFString)
            usleep(800_000)
            button = placeButton(bundleId, place)
        }
        guard let el = button else { throw fail(43, "I couldn't find \(place) in the app, so nothing was sent.") }
        AXUIElementPerformAction(el, kAXPressAction as CFString)
        let start = Date()
        while Date().timeIntervalSince(start) < 8 {
            usleep(400_000)
            if inPlace(bundleId, place) {
                usleep(500_000) // its message box finishes wiring up
                return
            }
        }
        throw fail(44, "I couldn't switch the app to \(place), so nothing was sent.")
    }

    /// A plain hand-off must not land in a place like Claude Duet: if one is open, go back out of it.
    static func leavePlaces(_ bundleId: String, _ places: [String]) {
        for _ in 0..<2 {
            guard places.contains(where: { inPlace(bundleId, $0) }), let pair = appElement(bundleId) else { return }
            if !pressMenu(pair.1, ["Go", "Back"]) { return }
            usleep(1_200_000)
        }
    }

    static func normTitle(_ t: String) -> String {
        var s = t.lowercased()
            .replacingOccurrences(of: "\u{2019}", with: "'").replacingOccurrences(of: "\u{2018}", with: "'")
            .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespaces)
        if s.hasSuffix("…") { s.removeLast() } else if s.hasSuffix("...") { s.removeLast(3) }
        return s.trimmingCharacters(in: .whitespaces)
    }

    /// The same chat? Loose like sameChatTitle in src/main/chats.ts: case and spacing don't matter,
    /// a title cut short with "…" matches its full version, "Title - Claude" matches "Title".
    static func sameTitle(_ a: String?, _ b: String?) -> Bool {
        guard let a, let b else { return false }
        let x = normTitle(a), y = normTitle(b)
        if x.isEmpty || y.isEmpty { return false }
        if x == y { return true }
        for (long, short, raw) in [(x, y, b), (y, x, a)] {
            for sep in [" - ", " – ", " | "] where long.hasPrefix(short + sep) { return true }
            let cut = raw.trimmingCharacters(in: .whitespaces).hasSuffix("…") || raw.trimmingCharacters(in: .whitespaces).hasSuffix("...")
            if cut && short.count >= 8 && long.hasPrefix(short) { return true }
        }
        return false
    }

    static func fail(_ code: Int, _ message: String) -> NSError {
        NSError(domain: "watson", code: code, userInfo: [NSLocalizedDescriptionKey: message])
    }

    /// Makes the chat titled `title` the open one, or throws (and nothing is pasted): if another chat
    /// is open, its sidebar entry is pressed (after switching the app to its chat view if needed),
    /// and the open chat's title is checked again.
    static func ensureChat(_ bundleId: String, title: String, chatMenu: [String]?) throws {
        func read() -> (current: String?, chats: [ChatEntry], mode: String?)? {
            guard let pair = appElement(bundleId), let w = mainWindow(pair.1) else { return nil }
            return readChats(w)
        }
        // Chromium apps fill their tree a moment after accessibility is switched on.
        var r = read()
        for _ in 0..<3 where r == nil || (r!.chats.isEmpty && r!.current == nil) {
            usleep(600_000)
            r = read()
        }
        if sameTitle(r?.current, title) { return }
        if let chatMenu, let mode = r?.mode, let want = chatMenu.last, mode.caseInsensitiveCompare(want) != .orderedSame,
           let pair = appElement(bundleId), pressMenu(pair.1, chatMenu) {
            usleep(1_200_000)
            r = read()
            if sameTitle(r?.current, title) { return }
        }
        var entry = r?.chats.first { sameTitle($0.title, title) }
        if entry == nil, let pair = appElement(bundleId), let item = findMenuItem(pair.1, matching: #"^show sidebar$"#) {
            AXUIElementPerformAction(item, kAXPressAction as CFString)
            usleep(800_000)
            entry = read()?.chats.first { sameTitle($0.title, title) }
        }
        guard let entry else { throw fail(16, "I couldn't find the chat “\(title)” in the sidebar, so nothing was sent.") }
        AXUIElementPerformAction(entry.el, kAXPressAction as CFString)
        let start = Date()
        while Date().timeIntervalSince(start) < 6 {
            usleep(400_000)
            if sameTitle(read()?.current, title) {
                usleep(400_000)
                return
            }
        }
        throw fail(17, "I couldn't open the chat “\(title)”, so nothing was sent.")
    }

    static func requireTrust() throws {
        guard AXIsProcessTrusted() else {
            throw NSError(domain: "watson", code: 10, userInfo: [NSLocalizedDescriptionKey: "Watson needs Accessibility permission to type into other apps. Turn it on in System Settings → Privacy & Security → Accessibility."])
        }
    }

    /// Bring an app (or a chat website in the browser) forward, focus its message box, paste the
    /// text (after a picture, if one is given) and optionally press Return. `openChat`: the message
    /// must go into the chat with this title; if it can't be opened, nothing is pasted.
    /// Returns the bundle id that received it and whether the picture was taken.
    static func sendPrompt(bundleId: String?, url: String?, browser: String?, newChat: Bool, openChat: String?, chatMenu: [String]?, text: String, image: Data?, files: [String] = [], submit: Bool, returnFocus: Bool, deadline: Double? = nil, place: (view: String?, name: String)? = nil, avoid: [String] = []) throws -> (target: String, imageAttached: Bool?, filesAttached: Int?) {
        try requireTrust()
        let previous = frontmost()?.bundleId
        var target = ""
        var box: AXUIElement?
        let chat = (openChat?.isEmpty == false) ? openChat : nil
        do {
            if let url, !url.isEmpty {
                guard let b = (browser?.isEmpty == false ? browser : nil) ?? defaultBrowser() else {
                    throw fail(12, "Couldn't find your web browser.")
                }
                target = b
                if newChat { run("/usr/bin/open", ["-b", b, url]) } else { run("/usr/bin/open", ["-b", b]) }
                try waitFront(b, seconds: 12)
                if let chat, !newChat { try ensureChat(b, title: chat, chatMenu: nil) }
                // Wait for the page's message box to exist (the page may still be loading).
                guard let input = waitForInput(b, seconds: newChat ? 15 : 5) else {
                    throw fail(14, "I couldn't find the chat's message box in your browser, so nothing was sent. Is the page signed in?")
                }
                usleep(newChat ? 900_000 : 150_000) // let the page finish wiring up the box
                _ = focus(input)
                usleep(200_000)
                box = input
            } else if let bundleId, !bundleId.isEmpty {
                target = bundleId
                // A closed app is launched; it needs longer to show its window and message box.
                let wasRunning = !NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).isEmpty
                if !wasRunning { log("Opening \(bundleId); it wasn't running.") }
                run("/usr/bin/open", ["-b", bundleId])
                try waitFront(bundleId, seconds: wasRunning ? 12 : 30)
                usleep(wasRunning ? 700_000 : 2_500_000)
                _ = waitForInput(bundleId, seconds: wasRunning ? 3 : 15) // wakes up the app's accessibility tree
                if let place {
                    // A place inside the app (Claude Duet) has its own box: open it, never "New Chat"
                    // (that would leave it). Checked before anything is pasted.
                    try openPlace(bundleId, view: place.view, place: place.name)
                } else {
                    // A plain chat: out of any such place first.
                    if !avoid.isEmpty { leavePlaces(bundleId, avoid) }
                    if newChat, let pair = appElement(bundleId), startNewChat(pair.1, chatMenu: chatMenu) {
                        usleep(900_000)
                    } else if let chat, !newChat {
                        try ensureChat(bundleId, title: chat, chatMenu: chatMenu)
                    }
                }
                guard let input = waitForInput(bundleId, seconds: wasRunning ? 6 : 15) else {
                    throw fail(15, "I couldn't find the app's message box, so nothing was sent.")
                }
                if let place, !inPlace(bundleId, place.name) {
                    throw fail(44, "I couldn't switch the app to \(place.name), so nothing was sent.")
                }
                if let other = avoid.first(where: { inPlace(bundleId, $0) }) {
                    throw fail(45, "The app is showing \(other) and I couldn't open a plain chat, so nothing was sent.")
                }
                _ = focus(input)
                box = input
            } else {
                throw fail(13, "That agent has no app or website set.")
            }
            // Last check right before typing: still the chat that was asked for.
            if place == nil, let chat, !newChat, let pair = appElement(target), let w = mainWindow(pair.1), !sameTitle(readChats(w).current, chat) {
                throw fail(17, "The chat “\(chat)” wasn't the open one when it was time to type, so nothing was sent.")
            }
            // Watson stops waiting at some point; past its deadline nothing is typed (it would arrive
            // after Watson already said it didn't work).
            if let deadline, Date().timeIntervalSince1970 * 1000 > deadline {
                throw fail(36, "The app took too long to get ready, so nothing was sent.")
            }
        } catch {
            if returnFocus, let previous, previous != target { run("/usr/bin/open", ["-b", previous]) }
            throw error
        }

        var imageAttached: Bool?
        var filesAttached: Int?
        if !files.isEmpty {
            // Files go first; if the box didn't take them all, nothing is typed or sent.
            let saved = savePasteboard()
            let n = pasteFiles(files, near: box)
            filesAttached = n
            if n < files.count {
                restorePasteboard(saved)
                log("The message box showed \(n) of \(files.count) files; nothing was sent.")
                if returnFocus, let previous, previous != target { run("/usr/bin/open", ["-b", previous]) }
                throw fail(35, n == 0 ? "The app didn't take the file, so nothing was sent." : "The app took only \(n) of the \(files.count) files, so nothing was sent. Remove the attached ones in the app before trying again.")
            }
            if let image { imageAttached = pasteImage(image, near: box) }
            if let box { _ = focus(box) }
            paste(text, restore: false)
            restorePasteboard(saved)
        } else if let image {
            let saved = savePasteboard()
            imageAttached = pasteImage(image, near: box)
            if imageAttached == false { log("The message box didn't show the pasted picture; sending the text only.") }
            if let box { _ = focus(box) }
            paste(text, restore: false)
            restorePasteboard(saved)
        } else {
            paste(text)
        }
        if submit {
            key(36) // Return
            usleep(300_000)
        }
        if returnFocus, let previous, previous != target {
            usleep(400_000)
            run("/usr/bin/open", ["-b", previous])
        }
        return (target, imageAttached, filesAttached)
    }

    /// Labels of the button that copies a whole chat message ("Copy", "Copy response"), never
    /// "Copy code" or "Copy link".
    static let copyLabel = #"^copy( (response|message|answer|reply|text|to clipboard))?$"#

    /// The last message-copy button in a window (chat answers sit at the bottom). Read-only.
    static func lastCopyButton(_ window: AXUIElement) -> (el: AXUIElement, label: String)? {
        var found: (el: AXUIElement, label: String)?
        var visited = 0
        func walk(_ el: AXUIElement, depth: Int) {
            visited += 1
            if visited > 60_000 || depth > 120 { return }
            let role = string(el, kAXRoleAttribute) ?? ""
            if role == "AXToolbar" || role == "AXTabGroup" { return } // the browser's own buttons
            if role == "AXButton" {
                let label = [string(el, kAXDescriptionAttribute), string(el, kAXTitleAttribute), string(el, kAXHelpAttribute)]
                    .compactMap { $0?.trimmingCharacters(in: .whitespaces) }.first { !$0.isEmpty } ?? ""
                if label.range(of: copyLabel, options: [.regularExpression, .caseInsensitive]) != nil, (attr(el, kAXEnabledAttribute) as? Bool) != false {
                    found = (el, label)
                }
                return
            }
            for kid in children(el) { walk(kid, depth: depth + 1) }
        }
        walk(window, depth: 0)
        return found
    }

    static func pasteboardCount() -> Int {
        var n = 0
        if Thread.isMainThread { n = NSPasteboard.general.changeCount } else { DispatchQueue.main.sync { n = NSPasteboard.general.changeCount } }
        return n
    }

    /// Presses the last answer's Copy button and returns what it put on the clipboard; the user's own
    /// clipboard is put back right after. Web pages may only write the clipboard while their window
    /// is in front, so if nothing arrives the app is brought forward for a moment (when allowed) and
    /// focus goes back to where it was. `dryRun` only reports which button it would press.
    static func copyLast(bundleId: String, front: Bool, returnFocus: Bool, dryRun: Bool) throws -> [String: Any] {
        try requireTrust()
        guard let pair = appElement(bundleId), let window = mainWindow(pair.1) else { throw fail(20, "That app isn't open.") }
        var button = lastCopyButton(window)
        if button == nil {
            usleep(700_000) // Chromium fills its tree lazily
            button = lastCopyButton(window)
        }
        guard let hit = button else { throw fail(21, "No Copy button next to the answer.") }
        if dryRun { return ["label": hit.label, "pressed": false] }
        let saved = savePasteboard()
        func read(after count: Int, seconds: Double) -> String? {
            let start = Date()
            while Date().timeIntervalSince(start) < seconds {
                usleep(80_000)
                if pasteboardCount() != count {
                    var text: String?
                    DispatchQueue.main.sync { text = NSPasteboard.general.string(forType: .string) }
                    return text
                }
            }
            return nil
        }
        var count = pasteboardCount()
        AXUIElementPerformAction(hit.el, kAXPressAction as CFString)
        var text = read(after: count, seconds: 1.0)
        if text == nil && front {
            let previous = frontmost()?.bundleId
            run("/usr/bin/open", ["-b", bundleId])
            try? waitFront(bundleId, seconds: 3)
            usleep(250_000)
            count = pasteboardCount()
            let again = (appElement(bundleId).flatMap { mainWindow($0.1) }).flatMap { lastCopyButton($0) } ?? hit
            AXUIElementPerformAction(again.el, kAXPressAction as CFString)
            text = read(after: count, seconds: 1.5)
            if returnFocus, let previous, previous != bundleId { run("/usr/bin/open", ["-b", previous]) }
        }
        restorePasteboard(saved)
        return ["label": hit.label, "pressed": true, "text": text ?? NSNull()]
    }

    /// Typing into the app you're in: Backspace `deleteCount` times ("scratch that"), then paste the text.
    /// The app is brought forward only if it isn't already in front. Never presses Return.
    /// Returns false (and types nothing) when the focus clearly can't take text (a web page, a list,
    /// the desktop): the app keeps the words instead of losing them in a blind paste.
    @discardableResult
    static func edit(bundleId: String, deleteCount: Int, text: String) throws -> Bool {
        try requireTrust()
        if frontmost()?.bundleId != bundleId {
            run("/usr/bin/open", ["-b", bundleId])
            try waitFront(bundleId, seconds: 6)
            usleep(250_000)
        }
        if deleteCount == 0, !text.isEmpty, focusTakesText(bundleId) == false { return false }
        for _ in 0..<max(0, min(deleteCount, 4000)) {
            key(51) // Backspace
            usleep(5_000)
        }
        if !text.isEmpty { paste(text) }
        return true
    }

    /// Web browsers: what their pages report through accessibility can be trusted once it's awake.
    static let browsers: Set<String> = [
        "com.apple.Safari", "com.apple.SafariTechnologyPreview", "com.google.Chrome", "com.google.Chrome.beta",
        "com.google.Chrome.canary", "company.thebrowser.Browser", "company.thebrowser.dia", "com.brave.Browser",
        "com.microsoft.edgemac", "org.mozilla.firefox", "com.operasoftware.Opera", "com.vivaldi.Vivaldi",
        "app.zen-browser.zen", "org.chromium.Chromium",
    ]
    static var woken = Set<pid_t>()

    /// Chromium browsers build their pages' accessibility only when asked: turned on once per launch when
    /// dictation into one starts, so by the paste the focused element is the real one.
    static func wakeAccessibility(_ bundleId: String) {
        guard browsers.contains(bundleId), AXIsProcessTrusted(),
              let app = NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).first,
              !woken.contains(app.processIdentifier) else { return }
        woken.insert(app.processIdentifier)
        AXUIElementSetAttributeValue(AXUIElementCreateApplication(app.processIdentifier), "AXManualAccessibility" as CFString, kCFBooleanTrue)
    }

    /// Whether the focused element takes text: true, false (clearly not), or nil (can't tell: the paste is
    /// trusted). Electron apps often report no focus or a plain group while their box has it, so only roles
    /// that never take text, the desktop, and a browser's page itself say no.
    /// Ported from Coucou's FlowDictation.focusTakesText (MIT, Louis Raillé: THIRD_PARTY_NOTICES.md).
    static func focusTakesText(_ front: String) -> Bool? {
        let browser = browsers.contains(front)
        var value: CFTypeRef?
        let status = AXUIElementCopyAttributeValue(AXUIElementCreateSystemWide(), kAXFocusedUIElementAttribute as CFString, &value)
        if status == .noValue { return front == "com.apple.finder" || (browser && woken.count > 0) ? false : nil }
        guard status == .success, let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
        let element = value as! AXUIElement
        let role = string(element, kAXRoleAttribute)
        if browser, role == "AXWebArea" { return false }
        if let role, ["AXTextField", "AXTextArea", "AXComboBox", "AXSearchField", "AXWebArea"].contains(role) { return true }
        var settable: DarwinBoolean = false
        if AXUIElementIsAttributeSettable(element, kAXValueAttribute as CFString, &settable) == .success, settable.boolValue { return true }
        var range: CFTypeRef?
        if AXUIElementCopyAttributeValue(element, kAXSelectedTextRangeAttribute as CFString, &range) == .success { return true }
        let notText: Set<String> = ["AXList", "AXOutline", "AXTable", "AXRow", "AXCell", "AXBrowser", "AXImage",
                                    "AXButton", "AXCheckBox", "AXRadioButton", "AXSlider", "AXPopUpButton",
                                    "AXMenu", "AXMenuItem", "AXMenuBar", "AXMenuBarItem", "AXDockItem"]
        if let role, notText.contains(role) || browser { return false }
        return nil
    }

    /// Dictation: type text into the app the user was in (no Return).
    static func insert(bundleId: String, text: String) throws {
        try requireTrust()
        run("/usr/bin/open", ["-b", bundleId])
        try waitFront(bundleId, seconds: 6)
        usleep(250_000)
        paste(text)
    }
}

// MARK: - Calendar and Reminders (EventKit)

let eventStore = EKEventStore()

enum Apple {
    static func hex(_ cg: CGColor?) -> String {
        guard let cg, let c = NSColor(cgColor: cg)?.usingColorSpace(.sRGB) else { return "#0A84FF" }
        return String(format: "#%02X%02X%02X", Int(c.redComponent * 255), Int(c.greenComponent * 255), Int(c.blueComponent * 255))
    }

    static func status(_ type: EKEntityType) -> String {
        let s = EKEventStore.authorizationStatus(for: type)
        if #available(macOS 14.0, *) {
            if s == .fullAccess { return "granted" }
            if s == .writeOnly { return "writeOnly" }
        }
        switch s {
        case .authorized: return "granted"
        case .denied: return "denied"
        case .restricted: return "restricted"
        default: return "unknown"
        }
    }

    static func access(_ type: EKEntityType, _ done: @escaping (Bool) -> Void) {
        if status(type) == "granted" { return done(true) }
        let finish: (Bool, Error?) -> Void = { granted, _ in DispatchQueue.main.async { done(granted) } }
        if #available(macOS 14.0, *) {
            if type == .event { eventStore.requestFullAccessToEvents(completion: finish) }
            else { eventStore.requestFullAccessToReminders(completion: finish) }
        } else {
            eventStore.requestAccess(to: type, completion: finish)
        }
    }

    static func events(from: Date, to: Date) -> [[String: Any]] {
        let pred = eventStore.predicateForEvents(withStart: from, end: to, calendars: nil)
        return eventStore.events(matching: pred)
            .sorted { $0.startDate < $1.startDate }
            .prefix(60)
            .map { e -> [String: Any] in
                var o: [String: Any] = [
                    "title": e.title ?? "Untitled",
                    "start": e.startDate.timeIntervalSince1970,
                    "end": e.endDate.timeIntervalSince1970,
                    "allDay": e.isAllDay,
                    "calendar": e.calendar.title,
                    "color": hex(e.calendar.cgColor),
                    "id": e.eventIdentifier ?? "",
                    // One day of a repeating event: its own start, so a change can find that day again.
                    "occ": (e.occurrenceDate ?? e.startDate).timeIntervalSince1970,
                    "editable": e.calendar.allowsContentModifications,
                    "recurring": e.hasRecurrenceRules,
                ]
                if let l = e.location, !l.isEmpty { o["location"] = l }
                return o
            }
    }

    static func addEvent(title: String, start: Date, end: Date, allDay: Bool, location: String?, notes: String?, calendar: String? = nil) throws -> [String: Any] {
        let e = EKEvent(eventStore: eventStore)
        e.title = title
        e.startDate = start
        e.endDate = end
        e.isAllDay = allDay
        e.location = location
        e.notes = notes
        // No default calendar set (like Reminders' "No calendar has been set"): the first one that can be written to.
        e.calendar = (calendar.flatMap { $0.isEmpty ? nil : namedCalendar($0) }) ?? eventStore.defaultCalendarForNewEvents
            ?? eventStore.calendars(for: .event).first(where: { $0.allowsContentModifications })
        guard e.calendar != nil else { throw NSError(domain: "watson", code: 5, userInfo: [NSLocalizedDescriptionKey: "Calendar has no calendar Watson can add to. Open the Calendar app once, then try again."]) }
        try eventStore.save(e, span: .thisEvent, commit: true)
        return ["id": e.eventIdentifier ?? "", "title": title, "start": start.timeIntervalSince1970, "end": end.timeIntervalSince1970, "allDay": allDay, "calendar": e.calendar?.title ?? "", "color": hex(e.calendar?.cgColor)]
    }

    /// A calendar by name (e.g. "Watson" for planned blocks), created next to the default one if missing.
    /// Falls back to the default calendar when it can't be made.
    static func namedCalendar(_ name: String) -> EKCalendar? {
        if let found = eventStore.calendars(for: .event).first(where: { $0.title == name && $0.allowsContentModifications }) { return found }
        guard let source = (eventStore.defaultCalendarForNewEvents ?? eventStore.calendars(for: .event).first(where: { $0.allowsContentModifications }))?.source else { return eventStore.defaultCalendarForNewEvents }
        let cal = EKCalendar(for: .event, eventStore: eventStore)
        cal.title = name
        cal.source = source
        cal.cgColor = CGColor(red: 0.37, green: 0.36, blue: 0.9, alpha: 1)
        do { try eventStore.saveCalendar(cal, commit: true); return cal } catch { return eventStore.defaultCalendarForNewEvents }
    }

    /// One event by the id calendar.add returned (nil: not in the calendar), to check an add really happened.
    static func event(id: String) -> [String: Any]? {
        guard !id.isEmpty, let e = eventStore.event(withIdentifier: id) else { return nil }
        return ["id": e.eventIdentifier ?? id, "title": e.title ?? "", "start": e.startDate.timeIntervalSince1970, "end": e.endDate.timeIntervalSince1970, "allDay": e.isAllDay, "calendar": e.calendar?.title ?? ""]
    }

    /// One event as the app shows it (id + the day of a repeating one).
    static func eventDict(_ e: EKEvent) -> [String: Any] {
        var o: [String: Any] = [
            "id": e.eventIdentifier ?? "", "title": e.title ?? "", "start": e.startDate.timeIntervalSince1970,
            "end": e.endDate.timeIntervalSince1970, "allDay": e.isAllDay, "calendar": e.calendar?.title ?? "",
            "color": hex(e.calendar?.cgColor), "occ": (e.occurrenceDate ?? e.startDate).timeIntervalSince1970,
            "editable": e.calendar?.allowsContentModifications ?? false, "recurring": e.hasRecurrenceRules,
        ]
        if let l = e.location, !l.isEmpty { o["location"] = l }
        // Who else was invited (names only, never addresses): a recording of the meeting can name its people.
        let people = (e.attendees ?? []).filter { !$0.isCurrentUser }.compactMap { $0.name?.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty && !$0.contains("@") }
        if !people.isEmpty { o["people"] = Array(people.prefix(12)) }
        // Meeting links (Zoom, Meet, Teams…): the event's own URL and https links in its notes. Only addresses are
        // sent, never the notes' words; the app keeps only a video call's link.
        if let u = e.url, u.scheme == "https" { o["url"] = u.absoluteString }
        if let n = e.notes, !n.isEmpty, n.contains("https://"),
           let det = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) {
            let links = det.matches(in: n, options: [], range: NSRange(n.startIndex..., in: n))
                .compactMap { $0.url?.absoluteString }
                .filter { $0.hasPrefix("https://") }
            if !links.isEmpty { o["links"] = Array(links.prefix(6)) }
        }
        return o
    }

    /// The event by id; for a repeating event, the occurrence that started at `occ` (else its first).
    static func findEvent(id: String, occ: Date?) -> EKEvent? {
        guard !id.isEmpty else { return nil }
        if let occ {
            let pred = eventStore.predicateForEvents(withStart: occ.addingTimeInterval(-86_400), end: occ.addingTimeInterval(86_400), calendars: nil)
            let same = eventStore.events(matching: pred).filter { $0.eventIdentifier == id }
            if let hit = same.min(by: { abs(($0.occurrenceDate ?? $0.startDate).timeIntervalSince(occ)) < abs(($1.occurrenceDate ?? $1.startDate).timeIntervalSince(occ)) }) { return hit }
        }
        return eventStore.event(withIdentifier: id)
    }

    static func cantChange(_ e: EKEvent) -> NSError {
        NSError(domain: "watson", code: 6, userInfo: [NSLocalizedDescriptionKey: "“\(e.calendar?.title ?? "That calendar")” is read-only, so this event can't be changed from here."])
    }

    /// Changes one event (or, with `future`, this and the later ones of a repeating event). Only the fields given.
    static func updateEvent(_ msg: [String: Any]) throws -> [String: Any] {
        guard let e = findEvent(id: msg["eventId"] as? String ?? "", occ: date(msg["occ"])) else {
            throw NSError(domain: "watson", code: 7, userInfo: [NSLocalizedDescriptionKey: "That event isn't in Calendar anymore."])
        }
        guard e.calendar?.allowsContentModifications == true else { throw cantChange(e) }
        if let t = msg["title"] as? String, !t.trimmingCharacters(in: .whitespaces).isEmpty { e.title = t }
        if let a = msg["allDay"] as? Bool { e.isAllDay = a }
        let start = date(msg["start"]), end = date(msg["end"])
        if let start {
            // A new start alone keeps the event's length.
            let length = e.endDate.timeIntervalSince(e.startDate)
            e.startDate = start
            if end == nil { e.endDate = start.addingTimeInterval(max(length, 60)) }
        }
        if let end { e.endDate = end }
        guard e.endDate > e.startDate else { throw NSError(domain: "watson", code: 8, userInfo: [NSLocalizedDescriptionKey: "The event would end before it starts."]) }
        if let l = msg["location"] as? String { e.location = l.isEmpty ? nil : l }
        if let n = msg["notes"] as? String { e.notes = n.isEmpty ? nil : n }
        if let name = msg["calendar"] as? String, !name.isEmpty, name != e.calendar?.title {
            guard let cal = eventStore.calendars(for: .event).first(where: { $0.title == name && $0.allowsContentModifications }) else {
                throw NSError(domain: "watson", code: 9, userInfo: [NSLocalizedDescriptionKey: "There's no calendar called “\(name)” that can be changed."])
            }
            e.calendar = cal
        }
        let span: EKSpan = (msg["span"] as? String) == "future" ? .futureEvents : .thisEvent
        try eventStore.save(e, span: span, commit: true)
        return eventDict(e)
    }

    static func deleteEvent(_ msg: [String: Any]) throws -> [String: Any] {
        guard let e = findEvent(id: msg["eventId"] as? String ?? "", occ: date(msg["occ"])) else { return ["removed": false, "gone": true] }
        guard e.calendar?.allowsContentModifications == true else { throw cantChange(e) }
        let span: EKSpan = (msg["span"] as? String) == "future" ? .futureEvents : .thisEvent
        try eventStore.remove(e, span: span, commit: true)
        return ["removed": true]
    }

    /// The Mac's calendars: name, colour, and whether events on it can be changed.
    static func calendarList() -> [[String: Any]] {
        eventStore.calendars(for: .event)
            .map { ["name": $0.title, "color": hex($0.cgColor), "editable": $0.allowsContentModifications, "account": $0.source?.title ?? ""] }
    }

    /// Removes events Watson added (by the ids calendar.add returned). Returns how many were removed.
    static func removeEvents(ids: [String]) -> Int {
        var n = 0
        for id in ids {
            guard let e = eventStore.event(withIdentifier: id) else { continue }
            if (try? eventStore.remove(e, span: .thisEvent, commit: false)) != nil { n += 1 }
        }
        try? eventStore.commit()
        return n
    }

    /// "grocery" and "Groceries", "work" and "Work stuff": the same list. Lower-cased, a plural ending dropped.
    static func listKey(_ s: String) -> String {
        var k = s.lowercased().trimmingCharacters(in: .whitespaces)
        if k.hasSuffix("ies") { k = String(k.dropLast(3)) + "y" } else if k.hasSuffix("s") && !k.hasSuffix("ss") { k = String(k.dropLast()) }
        return k
    }

    /// Open reminders, soonest first. `list`: only that list (matched loosely); a name that matches no list gives
    /// nothing (never every list under that name). `limit`: how many (0 = all, for checks that must see every one).
    static func reminders(list: String?, limit: Int = 40, _ done: @escaping ([[String: Any]]) -> Void) {
        var calendars: [EKCalendar]?
        if let list, !list.isEmpty {
            let want = listKey(list)
            calendars = eventStore.calendars(for: .reminder).filter { $0.title.localizedCaseInsensitiveContains(list) || listKey($0.title).contains(want) }
            if calendars?.isEmpty == true { return done([]) }
        }
        let pred = eventStore.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: calendars)
        eventStore.fetchReminders(matching: pred) { found in
            let items = (found ?? [])
                .sorted { a, b in
                    let da = a.dueDateComponents.flatMap { Calendar.current.date(from: $0) } ?? .distantFuture
                    let db = b.dueDateComponents.flatMap { Calendar.current.date(from: $0) } ?? .distantFuture
                    return da < db
                }
                .prefix(limit > 0 ? limit : Int.max)
                .map { r -> [String: Any] in
                    var o: [String: Any] = [
                        "id": r.calendarItemIdentifier,
                        "title": r.title ?? "",
                        "list": r.calendar.title,
                        "color": hex(r.calendar.cgColor),
                        "priority": r.priority,
                    ]
                    if let d = r.dueDateComponents.flatMap({ Calendar.current.date(from: $0) }) { o["due"] = d.timeIntervalSince1970 }
                    return o
                }
            DispatchQueue.main.async { done(Array(items)) }
        }
    }

    static func addReminder(title: String, due: Date?, list: String?, listId: String? = nil, notes: String? = nil) throws -> [String: Any] {
        let r = EKReminder(eventStore: eventStore)
        r.title = title
        if let notes, !notes.isEmpty { r.notes = notes }
        // listId: the exact list an earlier item of the same request went to (two accounts can both
        // have a list called "Reminders"; a name alone could split one request across them).
        let (cal, created): (EKCalendar, Bool)
        if let listId, let c = eventStore.calendar(withIdentifier: listId), c.allowsContentModifications {
            (cal, created) = (c, false)
        } else {
            (cal, created) = try reminderList(named: list)
        }
        r.calendar = cal
        if let due {
            r.dueDateComponents = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: due)
            r.addAlarm(EKAlarm(absoluteDate: due))
        }
        try eventStore.save(r, commit: true)
        return ["title": title, "list": cal.title, "listId": cal.calendarIdentifier, "created": created]
    }

    /// The list a new reminder goes to. A named list: an exact (case-insensitive) title, then one
    /// containing the words; none = a new list with that name. No name: the default list, else the
    /// first list that can be written to, else a new "Reminders" list (seen: macOS with no default
    /// set refused every save with "No calendar has been set").
    static func reminderList(named list: String?) throws -> (EKCalendar, Bool) {
        let all = eventStore.calendars(for: .reminder).filter { $0.allowsContentModifications }
        let name = (list ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !name.isEmpty {
            if let c = all.first(where: { $0.title.caseInsensitiveCompare(name) == .orderedSame }) ?? all.first(where: { $0.title.localizedCaseInsensitiveContains(name) }) {
                return (c, false)
            }
            // A shared list you can only view: say so rather than quietly making a second one.
            if let ro = eventStore.calendars(for: .reminder).first(where: { $0.title.caseInsensitiveCompare(name) == .orderedSame }) {
                throw NSError(domain: "watson", code: 6, userInfo: [NSLocalizedDescriptionKey: "The \(ro.title) list is shared with you as view-only, so nothing can be added to it. Ask its owner to let you edit it, or name another list."])
            }
        } else if let c = eventStore.defaultCalendarForNewReminders(), c.allowsContentModifications {
            return (c, false)
        } else if let c = all.first {
            return (c, false)
        }
        let c = EKCalendar(for: .reminder, eventStore: eventStore)
        c.title = name.isEmpty ? "Reminders" : name.prefix(1).uppercased() + name.dropFirst()
        let sources = eventStore.sources
        guard let source = eventStore.defaultCalendarForNewReminders()?.source
            ?? all.first?.source
            ?? sources.first(where: { $0.sourceType == .calDAV && $0.title.localizedCaseInsensitiveContains("icloud") })
            ?? sources.first(where: { $0.sourceType == .local })
        else { throw NSError(domain: "watson", code: 5, userInfo: [NSLocalizedDescriptionKey: "Reminders has no account to make a list in. Open the Reminders app once, then try again."]) }
        c.source = source
        try eventStore.saveCalendar(c, commit: true)
        return (c, true)
    }

    /// A new due date (or none) for one open reminder, by id; its alarm follows the date (Today's date picker).
    static func setReminderDue(id: String, due: Date?) throws -> [String: Any] {
        guard let r = eventStore.calendarItem(withIdentifier: id) as? EKReminder, !r.isCompleted else {
            throw NSError(domain: "watson", code: 4, userInfo: [NSLocalizedDescriptionKey: "That reminder isn't open any more."])
        }
        guard r.calendar.allowsContentModifications else {
            throw NSError(domain: "watson", code: 4, userInfo: [NSLocalizedDescriptionKey: "\(r.calendar.title) can't be changed from this Mac."])
        }
        for a in r.alarms ?? [] where a.absoluteDate != nil { r.removeAlarm(a) }
        if let due {
            r.dueDateComponents = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: due)
            r.addAlarm(EKAlarm(absoluteDate: due))
        } else {
            r.dueDateComponents = nil
        }
        try eventStore.save(r, commit: true)
        return ["title": r.title ?? "", "due": due.map { $0.timeIntervalSince1970 } as Any]
    }

    /// Marks one incomplete reminder done: an exact title match wins, otherwise a single
    /// reminder containing the words. Several possible matches is an error that lists them.
    /// `id` (from reminders.list): exactly that reminder, even when two have the same title in different lists.
    static func completeReminder(_ match: String, id: String? = nil, _ done: @escaping (Result<[String: Any], Error>) -> Void) {
        let pred = eventStore.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: nil)
        eventStore.fetchReminders(matching: pred) { found in
            let all = found ?? []
            let q = match.trimmingCharacters(in: .whitespaces).lowercased()
            let byId = (id ?? "").isEmpty ? [] : all.filter { $0.calendarItemIdentifier == id }
            let exact = all.filter { ($0.title ?? "").lowercased() == q }
            let partial = all.filter { ($0.title ?? "").lowercased().contains(q) }
            let pick = byId.count == 1 ? byId : exact.count == 1 ? exact : partial
            DispatchQueue.main.async {
                func fail(_ m: String) { done(.failure(NSError(domain: "watson", code: 4, userInfo: [NSLocalizedDescriptionKey: m]))) }
                guard !q.isEmpty, let r = pick.first else { return fail("There's no open reminder called \"\(match)\".") }
                if pick.count > 1 { return fail("Several reminders match: \(pick.prefix(5).compactMap { $0.title }.joined(separator: ", ")). Which one?") }
                r.isCompleted = true
                do {
                    try eventStore.save(r, commit: true)
                    done(.success(["title": r.title ?? match, "list": r.calendar.title]))
                } catch { done(.failure(error)) }
            }
        }
    }
}

// MARK: - Screenshots (ScreenCaptureKit)

@available(macOS 14.0, *)
enum Capture {
    /// The app's front window as a JPEG whose long side is at most `maxSide` pixels.
    static func window(bundleId: String, match: String, maxSide: Int, quality: Double, done: @escaping (Result<[String: Any], Error>) -> Void) {
        guard let app = NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).first else {
            return done(.failure(AX.fail(20, "That app isn't open.")))
        }
        let name = app.localizedName ?? bundleId
        // On-screen windows, front to back: the app's first normal window is the one in front.
        let info = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]) ?? []
        let mine = info.filter { w in
            guard (w[kCGWindowOwnerPID as String] as? Int32) == app.processIdentifier, (w[kCGWindowLayer as String] as? Int) == 0,
                  let b = w[kCGWindowBounds as String] as? [String: Any], let bw = b["Width"] as? Double, let bh = b["Height"] as? Double else { return false }
            return bw >= 120 && bh >= 120
        }
        let pick = (match.isEmpty ? nil : mine.first { (($0[kCGWindowName as String] as? String) ?? "").range(of: match, options: .caseInsensitive) != nil }) ?? mine.first
        guard let pick, let number = pick[kCGWindowNumber as String] as? UInt32 else {
            return done(.failure(AX.fail(21, "I couldn't find \(name)'s window on screen. Is it open and not minimized?")))
        }
        shoot(number: number, name: name, bundleId: bundleId, maxSide: maxSide, quality: quality, done: done)
    }

    /// The front-most normal window on screen that isn't Watson's (or the helper's), and its app.
    static func front(maxSide: Int, quality: Double, done: @escaping (Result<[String: Any], Error>) -> Void) {
        let me = ProcessInfo.processInfo.processIdentifier
        let info = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]) ?? []
        for w in info {
            guard let pid = w[kCGWindowOwnerPID as String] as? Int32, pid != me, (w[kCGWindowLayer as String] as? Int) == 0,
                  let b = w[kCGWindowBounds as String] as? [String: Any], let bw = b["Width"] as? Double, let bh = b["Height"] as? Double,
                  bw >= 120, bh >= 120, let number = w[kCGWindowNumber as String] as? UInt32 else { continue }
            let app = NSRunningApplication(processIdentifier: pid)
            let bundle = app?.bundleIdentifier ?? ""
            let owner = (w[kCGWindowOwnerName as String] as? String) ?? app?.localizedName ?? ""
            // Watson itself (its panels, the notch, an agent's page) is never the window you mean.
            if bundle == "com.watson.assistant" || bundle.hasPrefix("com.github.Electron") || owner.localizedCaseInsensitiveContains("Watson") { continue }
            return shoot(number: number, name: app?.localizedName ?? owner, bundleId: bundle, maxSide: maxSide, quality: quality, done: done)
        }
        done(.failure(AX.fail(21, "There's no window in front to show.")))
    }

    private static func shoot(number: UInt32, name: String, bundleId: String, maxSide: Int, quality: Double, done: @escaping (Result<[String: Any], Error>) -> Void) {
        SCShareableContent.getExcludingDesktopWindows(true, onScreenWindowsOnly: true) { content, error in
            guard let content, let w = content.windows.first(where: { $0.windowID == number }) else {
                return done(.failure(AX.fail(22, error?.localizedDescription ?? "I couldn't capture \(name)'s window.")))
            }
            let filter = SCContentFilter(desktopIndependentWindow: w)
            let px = Double(filter.pointPixelScale)
            let pw = w.frame.width * px, ph = w.frame.height * px
            let scale = min(1.0, Double(maxSide) / max(pw, ph, 1))
            let config = SCStreamConfiguration()
            config.width = max(1, Int(pw * scale))
            config.height = max(1, Int(ph * scale))
            config.showsCursor = false
            config.ignoreShadowsSingleWindow = true
            SCScreenshotManager.captureImage(contentFilter: filter, configuration: config) { image, error in
                guard let image else { return done(.failure(AX.fail(23, error?.localizedDescription ?? "The screenshot didn't work."))) }
                let rep = NSBitmapImageRep(cgImage: image)
                guard let jpeg = rep.representation(using: .jpeg, properties: [.compressionFactor: quality]) else {
                    return done(.failure(AX.fail(24, "The screenshot couldn't be saved as a picture.")))
                }
                done(.success(["image": jpeg.base64EncodedString(), "width": image.width, "height": image.height, "title": w.title ?? "", "app": name, "bundleId": bundleId]))
            }
        }
    }
}

@available(macOS 14.0, *)
extension Capture {
    /// The whole screen under the pointer, as the user sees it, minus Watson's own windows. Downscaled JPEG.
    static func display(maxSide: Int, quality: Double, done: @escaping (Result<[String: Any], Error>) -> Void) {
        SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: true) { content, error in
            let p = NSEvent.mouseLocation
            let screenId = NSScreen.screens.first(where: { NSMouseInRect(p, $0.frame, false) })?.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber
            guard let content, let display = content.displays.first(where: { $0.displayID == screenId?.uint32Value }) ?? content.displays.first else {
                return done(.failure(AX.fail(22, error?.localizedDescription ?? "I couldn't capture the screen.")))
            }
            let mine = content.windows.filter { ($0.owningApplication?.applicationName ?? "").localizedCaseInsensitiveContains("Watson") }
            let filter = SCContentFilter(display: display, excludingWindows: mine)
            let px = Double(filter.pointPixelScale)
            let pw = Double(display.width) * px, ph = Double(display.height) * px
            let scale = min(1.0, Double(maxSide) / max(pw, ph, 1))
            let config = SCStreamConfiguration()
            config.width = max(1, Int(pw * scale))
            config.height = max(1, Int(ph * scale))
            config.showsCursor = false
            SCScreenshotManager.captureImage(contentFilter: filter, configuration: config) { image, error in
                guard let image else { return done(.failure(AX.fail(23, error?.localizedDescription ?? "The screenshot didn't work."))) }
                let rep = NSBitmapImageRep(cgImage: image)
                guard let jpeg = rep.representation(using: .jpeg, properties: [.compressionFactor: quality]) else {
                    return done(.failure(AX.fail(24, "The screenshot couldn't be saved as a picture.")))
                }
                done(.success(["image": jpeg.base64EncodedString(), "width": image.width, "height": image.height, "title": "screen", "app": "screen"]))
            }
        }
    }
}


// MARK: - Forms (fill_form): read the front window's fields, fill them, press a button only when told to

/// A form in any app or web page, through Accessibility. Reading changes nothing. Filling clicks into each field
/// and pastes (web forms see a real input that way), ticks boxes and picks menu items; it never touches a
/// password field. Pressing a button (Submit) only happens with `form.submit`, which Watson sends only after the
/// user approved the filled form on a card.
enum Forms {
    static let roles: Set<String> = ["AXTextField", "AXTextArea", "AXComboBox", "AXCheckBox", "AXRadioButton", "AXPopUpButton"]

    struct Field { let el: AXUIElement; let kind: String; let label: String }

    static func kind(_ el: AXUIElement, _ role: String) -> String {
        switch role {
        case "AXTextField": return AX.string(el, kAXSubroleAttribute) == "AXSecureTextField" ? "secure" : "text"
        case "AXTextArea": return "textarea"
        case "AXComboBox": return "combo"
        case "AXCheckBox": return "checkbox"
        case "AXRadioButton": return "radio"
        default: return "popup"
        }
    }

    /// The fields in reading order (and the window's buttons). A field's label is its own title, description or
    /// placeholder, else the text just before it on the page.
    static func scan(_ window: AXUIElement) -> (fields: [Field], buttons: [String]) {
        var fields: [Field] = []
        var buttons: [String] = []
        var lastText = ""
        var visited = 0
        let deadline = Date().addingTimeInterval(4)
        func walk(_ el: AXUIElement, depth: Int) {
            visited += 1
            if visited > 40_000 || depth > 90 || Date() > deadline { return }
            let role = AX.string(el, kAXRoleAttribute) ?? ""
            if role == "AXToolbar" || role == "AXMenuBar" { return }
            // A tab group holds the page itself (Safari's web area, a settings pane): skip only its tab buttons.
            if role == "AXTabGroup" {
                for kid in AX.children(el) where AX.string(kid, kAXRoleAttribute) != "AXRadioButton" { walk(kid, depth: depth + 1) }
                return
            }
            if role == "AXStaticText" {
                let v = (AX.string(el, kAXValueAttribute) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                if !v.isEmpty && v.count <= 120 { lastText = v }
            }
            if role == "AXButton", buttons.count < 40 {
                let b = AX.buttonLabel(el)
                if !b.isEmpty, b.count <= 40, !buttons.contains(b) { buttons.append(b) }
            }
            if roles.contains(role), AX.string(el, kAXSubroleAttribute) != "AXSearchField" {
                let own = [AX.string(el, kAXTitleAttribute), AX.string(el, kAXDescriptionAttribute), AX.string(el, "AXPlaceholderValue")]
                    .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }.first { !$0.isEmpty }
                fields.append(Field(el: el, kind: kind(el, role), label: String((own ?? lastText).prefix(120))))
                if role != "AXComboBox" { return }
            }
            for kid in AX.children(el) { walk(kid, depth: depth + 1) }
        }
        walk(window, depth: 0)
        return (fields, buttons)
    }

    static func window(_ bundleId: String) throws -> AXUIElement {
        try AX.requireTrust()
        guard let pair = AX.appElement(bundleId) else { throw AX.fail(60, "That app isn't open.") }
        guard let w = AX.mainWindow(pair.1) ?? AX.windows(pair.1).first else { throw AX.fail(61, "That app has no open window.") }
        return w
    }

    static func value(_ f: Field) -> Any {
        if f.kind == "secure" { return "" }
        let v = AX.attr(f.el, kAXValueAttribute)
        if f.kind == "checkbox" || f.kind == "radio" { return ((v as? NSNumber)?.intValue ?? 0) == 1 }
        if f.kind == "popup" { return (v as? String) ?? AX.string(f.el, kAXTitleAttribute) ?? "" }
        return (v as? String) ?? ""
    }

    static func read(_ bundleId: String) throws -> [String: Any] {
        let w = try window(bundleId)
        var r = scan(w)
        if r.fields.isEmpty { usleep(900_000); r = scan(w) }
        let rows = r.fields.enumerated().map { (i, f) -> [String: Any] in
            ["index": i, "kind": f.kind, "label": f.label, "value": value(f), "enabled": (AX.attr(f.el, kAXEnabledAttribute) as? Bool) ?? true]
        }
        return ["title": AX.string(w, kAXTitleAttribute) ?? "", "fields": rows, "buttons": r.buttons]
    }

    /// Fills the given fields (by index, checked against the label read before: a page that changed is left
    /// alone). The app comes to the front, as typing needs.
    static func fill(_ bundleId: String, _ wanted: [[String: Any]]) throws -> [[String: Any]] {
        let w = try window(bundleId)
        AX.run("/usr/bin/open", ["-b", bundleId])
        try AX.waitFront(bundleId, seconds: 6)
        usleep(300_000)
        let fields = scan(w).fields
        var out: [[String: Any]] = []
        // The user's clipboard is saved once and put back once at the end (pasting field after field would otherwise
        // save the previous field's text as "the user's clipboard").
        let savedClip = AX.savePasteboard()
        defer { AX.restorePasteboard(savedClip) }
        var pid: pid_t = 0
        AXUIElementGetPid(w, &pid)
        let appEl = AXUIElementCreateApplication(pid)
        var stopped: String? = nil
        for item in wanted {
            let i = (item["index"] as? NSNumber)?.intValue ?? -1
            let text = item["value"] as? String ?? ""
            let label = item["label"] as? String ?? ""
            var row: [String: Any] = ["index": i]
            // The user switched apps mid-way: nothing more is pasted (it would land in whatever app is in front).
            if stopped == nil, AX.frontmost()?.bundleId != bundleId { stopped = "the app wasn't in front any more" }
            if let why = stopped { row["ok"] = false; row["why"] = why; out.append(row); continue }
            guard i >= 0, i < fields.count else { row["ok"] = false; row["why"] = "not on the page any more"; out.append(row); continue }
            let f = fields[i]
            if !label.isEmpty, f.label != label { row["ok"] = false; row["why"] = "the form changed"; out.append(row); continue }
            switch f.kind {
            case "secure":
                row["ok"] = false; row["why"] = "a password field: the user fills it"
            case "checkbox", "radio":
                let want = ["true", "yes", "1", "on", "checked"].contains(text.lowercased())
                if (value(f) as? Bool) != want, f.kind == "checkbox" || want { AXUIElementPerformAction(f.el, kAXPressAction as CFString) }
                usleep(120_000)
                row["ok"] = (value(f) as? Bool) == want
            case "popup":
                AXUIElementPerformAction(f.el, kAXPressAction as CFString)
                usleep(350_000)
                var picked = false
                func find(_ el: AXUIElement, _ depth: Int) {
                    if picked || depth > 6 { return }
                    for kid in AX.children(el) {
                        if AX.string(kid, kAXRoleAttribute) == "AXMenuItem", (AX.string(kid, kAXTitleAttribute) ?? "").caseInsensitiveCompare(text) == .orderedSame {
                            AXUIElementPerformAction(kid, kAXPressAction as CFString)
                            picked = true
                            return
                        }
                        find(kid, depth + 1)
                    }
                }
                find(f.el, 0)
                if !picked { AX.key(53) } // Escape: close the menu, nothing chosen
                usleep(150_000)
                row["ok"] = picked
                if !picked { row["why"] = "no option called that" }
            default:
                // Into the field, empty it, paste: the page sees a real input.
                AXUIElementSetAttributeValue(f.el, kAXFocusedAttribute as CFString, kCFBooleanTrue)
                usleep(120_000)
                // Paste only into this field: a field that didn't take focus would get the text added to the last one.
                let focused = AX.attr(appEl, kAXFocusedUIElementAttribute)
                guard let fe = focused, CFGetTypeID(fe) == AXUIElementGetTypeID(), CFEqual(fe, f.el) else {
                    row["ok"] = false; row["why"] = "the field didn't take focus"; out.append(row); continue
                }
                guard AX.frontmost()?.bundleId == bundleId else {
                    stopped = "the app wasn't in front any more"
                    row["ok"] = false; row["why"] = stopped!; out.append(row); continue
                }
                AXUIElementSetAttributeValue(f.el, kAXValueAttribute as CFString, "" as CFString)
                AX.paste(text, restore: false)
                let now = (AX.attr(f.el, kAXValueAttribute) as? String) ?? ""
                row["ok"] = now.contains(text.prefix(40))
                if row["ok"] as? Bool != true { row["why"] = "the text didn't show in the field" }
            }
            out.append(row)
        }
        return out
    }

    /// Presses the button with exactly this label (Submit, Send, Next). Only after the user approved.
    static func press(_ bundleId: String, _ label: String) throws {
        let w = try window(bundleId)
        var hit: AXUIElement?
        var visited = 0
        func walk(_ el: AXUIElement, _ depth: Int) {
            visited += 1
            if hit != nil || visited > 40_000 || depth > 90 { return }
            if AX.string(el, kAXRoleAttribute) == "AXButton", AX.buttonLabel(el) == label, (AX.attr(el, kAXEnabledAttribute) as? Bool) != false { hit = el; return }
            for kid in AX.children(el) { walk(kid, depth + 1) }
        }
        walk(w, 0)
        guard let b = hit else { throw AX.fail(62, "The “\(label)” button isn't on the page, so nothing was pressed.") }
        AXUIElementPerformAction(b, kAXPressAction as CFString)
    }
}

// MARK: - Desktop widgets (read only)

/// The words in a picture, read on this Mac by Apple's Vision text recognition (nothing leaves the Mac), top to bottom.
enum TextReader {
    /// `accurate`: a screenshot or photo the user wants the words of (slower, with language correction); fast is plenty
    /// for a widget's large, clear text and keeps a read of many widgets quick.
    /// `codes`: ID numbers and dates (a passport, a green card): accurate, but no language correction, which is slower and
    /// "corrects" A-numbers and card codes into words.
    static func lines(_ img: CGImage, accurate: Bool = false, codes: Bool = false) -> [String] {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = accurate || codes ? .accurate : .fast
        request.usesLanguageCorrection = accurate && !codes
        do {
            try VNImageRequestHandler(cgImage: img, options: [:]).perform([request])
        } catch {
            return []
        }
        let found: [VNRecognizedTextObservation] = request.results ?? []
        return found
            .sorted { $0.boundingBox.minY > $1.boundingBox.minY }
            .compactMap { $0.topCandidates(1).first?.string }
    }
}

/// The widgets on the desktop (Calendar, Stocks, third-party iPhone widgets like Canvas). They are
/// windows of Notification Center at the desktop-widget layer, listed even while app windows cover
/// them. Their accessibility tree isn't readable, so they are captured as pictures (and their words read
/// from those with `TextReader`).
/// Nothing here clicks or changes them.
enum DesktopWidgets {
    static let layer = -2147483601 // the window layer macOS puts desktop widgets on

    struct Item { let id: UInt32; let name: String; let frame: CGRect }

    /// In reading order (top to bottom, then left to right), so the numbers follow the desktop.
    static func list() -> [Item] {
        let nc = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.notificationcenterui").map { $0.processIdentifier }
        let info = (CGWindowListCopyWindowInfo([.optionAll], kCGNullWindowID) as? [[String: Any]]) ?? []
        let items: [Item] = info.compactMap { w in
            let pid = w[kCGWindowOwnerPID as String] as? Int32 ?? -1
            guard nc.contains(pid) || (w[kCGWindowOwnerName as String] as? String) == "Notification Center",
                  (w[kCGWindowLayer as String] as? Int) == layer,
                  let n = w[kCGWindowNumber as String] as? UInt32,
                  let b = w[kCGWindowBounds as String] as? [String: Any],
                  let x = b["X"] as? Double, let y = b["Y"] as? Double, let bw = b["Width"] as? Double, let bh = b["Height"] as? Double,
                  bw >= 60, bh >= 60, bw <= 1000, bh <= 1000 else { return nil }
            return Item(id: n, name: w[kCGWindowName as String] as? String ?? "", frame: CGRect(x: x, y: y, width: bw, height: bh))
        }
        return items.sorted { a, b in a.frame.minY != b.frame.minY ? a.frame.minY < b.frame.minY : a.frame.minX < b.frame.minX }
    }

    /// Rows of tiles at their own point size, wrapped at a width that keeps the picture squarish.
    static func grid(_ sizes: [CGSize], gap: CGFloat = 8) -> (frames: [CGRect], size: CGSize) {
        guard !sizes.isEmpty else { return ([], .zero) }
        let area = sizes.reduce(0) { $0 + ($1.width + gap) * ($1.height + gap) }
        let widest = sizes.map(\.width).max() ?? 0
        let rowWidth = max(widest, (area * 1.3).squareRoot())
        var frames: [CGRect] = []
        var x = gap, y = gap, rowH: CGFloat = 0, maxX: CGFloat = 0
        for s in sizes {
            if x > gap && x + s.width > rowWidth + gap {
                x = gap; y += rowH + gap; rowH = 0
            }
            frames.append(CGRect(x: x, y: y, width: s.width, height: s.height))
            x += s.width + gap
            rowH = max(rowH, s.height)
            maxX = max(maxX, x)
        }
        return (frames, CGSize(width: maxX, height: y + rowH + gap))
    }

    /// One window at 1× point size: ScreenCaptureKit first, then the screencapture tool.
    @available(macOS 14.0, *)
    static func capture(_ item: Item, _ sc: SCWindow?, scale: CGFloat = 1, done: @escaping (CGImage?, Bool) -> Void) {
        guard let sc else { return done(fallback(item), true) }
        let config = SCStreamConfiguration()
        config.width = max(1, Int(item.frame.width * scale))
        config.height = max(1, Int(item.frame.height * scale))
        config.showsCursor = false
        config.ignoreShadowsSingleWindow = true
        SCScreenshotManager.captureImage(contentFilter: SCContentFilter(desktopIndependentWindow: sc), configuration: config) { image, _ in
            if let image { done(image, false) } else { done(fallback(item), true) }
        }
    }

    static func fallback(_ item: Item) -> CGImage? {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("watson-widget-\(item.id)-\(UUID().uuidString).png")
        defer { try? FileManager.default.removeItem(at: file) }
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
        p.arguments = ["-x", "-o", "-l", String(item.id), file.path]
        do { try p.run() } catch { return nil }
        p.waitUntilExit()
        // Read it into memory before the file is removed (images decode lazily).
        guard p.terminationStatus == 0, let data = try? Data(contentsOf: file), let src = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        return CGImageSourceCreateImageAtIndex(src, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary)
    }

    /// Each widget as its own clean JPEG (no number badge), for the dashboard's mirrors and for
    /// reading one widget. `scale` 2 is Retina; the long side is kept at most `maxSide` pixels.
    @available(macOS 14.0, *)
    static func images(_ items: [Item], scale: CGFloat, maxSide: Int, quality: Double, png: Bool, done: @escaping ([[String: Any]]) -> Void) {
        guard !items.isEmpty else { return done([]) }
        SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: false) { content, _ in
            let windows = content?.windows ?? []
            var rows = [[String: Any]?](repeating: nil, count: items.count)
            let lock = NSLock()
            let group = DispatchGroup()
            for (i, item) in items.enumerated() {
                group.enter()
                let s = min(scale, CGFloat(maxSide) / max(item.frame.width, item.frame.height, 1))
                capture(item, windows.first { $0.windowID == item.id }, scale: max(0.25, s)) { img, _ in
                    var row: [String: Any] = ["id": Int(item.id), "name": item.name, "width": Int(item.frame.width), "height": Int(item.frame.height)]
                    // PNG keeps the widget's own rounded shape (the window around it is transparent).
                    if let img, let data = png ? NSBitmapImageRep(cgImage: img).representation(using: .png, properties: [:])
                        : NSBitmapImageRep(cgImage: img).representation(using: .jpeg, properties: [.compressionFactor: quality]) {
                        row["image"] = data.base64EncodedString()
                        row["format"] = png ? "png" : "jpeg"
                    }
                    lock.lock(); rows[i] = row; lock.unlock()
                    group.leave()
                }
            }
            group.notify(queue: .global(qos: .userInitiated)) { done(rows.compactMap { $0 }) }
        }
    }

    /// The requested widgets (all by default) as one numbered JPEG, long side at most `maxSide`.
    @available(macOS 14.0, *)
    static func composite(ids: [UInt32]?, maxSide: Int, quality: Double, done: @escaping (Result<[String: Any], Error>) -> Void) {
        let items = list().filter { ids == nil || ids!.contains($0.id) }
        guard !items.isEmpty else { return done(.success(["names": [String](), "widgets": [[String: Any]]()])) }
        let started = Date()
        SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: false) { content, _ in
            let windows = content?.windows ?? []
            var images = [CGImage?](repeating: nil, count: items.count)
            var fallbacks = 0
            let lock = NSLock()
            let group = DispatchGroup()
            for (i, item) in items.enumerated() {
                group.enter()
                capture(item, windows.first { $0.windowID == item.id }) { img, fell in
                    lock.lock(); images[i] = img; if fell { fallbacks += 1 }; lock.unlock()
                    group.leave()
                }
            }
            group.notify(queue: .global(qos: .userInitiated)) {
                let shown = items.indices.filter { images[$0] != nil }
                guard !shown.isEmpty else { return done(.failure(AX.fail(30, "I couldn't take a picture of your desktop widgets."))) }
                let layout = grid(shown.map { items[$0].frame.size })
                let scale = min(1, CGFloat(maxSide) / max(layout.size.width, layout.size.height, 1))
                let W = max(1, Int(layout.size.width * scale)), H = max(1, Int(layout.size.height * scale))
                guard let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else {
                    return done(.failure(AX.fail(31, "I couldn't put the widget pictures together.")))
                }
                ctx.setFillColor(CGColor(gray: 0.16, alpha: 1))
                ctx.fill(CGRect(x: 0, y: 0, width: W, height: H))
                ctx.interpolationQuality = .high
                // Core Graphics counts from the bottom; the layout counts from the top.
                ctx.translateBy(x: 0, y: CGFloat(H)); ctx.scaleBy(x: scale, y: -scale)
                NSGraphicsContext.saveGraphicsState()
                NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: true)
                var listed: [[String: Any]] = []
                for (n, i) in shown.enumerated() {
                    let r = layout.frames[n]
                    ctx.saveGState()
                    ctx.translateBy(x: r.minX, y: r.maxY); ctx.scaleBy(x: 1, y: -1)
                    ctx.draw(images[i]!, in: CGRect(origin: .zero, size: r.size))
                    ctx.restoreGState()
                    // A small number badge in the tile's top-left corner.
                    let label = "\(n + 1)" as NSString
                    let attrs: [NSAttributedString.Key: Any] = [.font: NSFont.boldSystemFont(ofSize: 11), .foregroundColor: NSColor.white]
                    let ts = label.size(withAttributes: attrs)
                    let badge = CGRect(x: r.minX + 4, y: r.minY + 4, width: max(17, ts.width + 8), height: 17)
                    NSColor(white: 0, alpha: 0.72).setFill()
                    NSBezierPath(roundedRect: badge, xRadius: 8.5, yRadius: 8.5).fill()
                    label.draw(at: CGPoint(x: badge.midX - ts.width / 2, y: badge.midY - ts.height / 2), withAttributes: attrs)
                    // Its words too (Apple's text recognition, on this Mac): Watson can answer from them without the picture.
                    // (Only within the first 6 s, so many widgets never make the whole read time out.)
                    let words = Date().timeIntervalSince(started) < 6 ? TextReader.lines(images[i]!).joined(separator: "\n") : ""
                    listed.append(["index": n + 1, "id": Int(items[i].id), "name": items[i].name, "width": Int(r.width), "height": Int(r.height), "text": words])
                }
                NSGraphicsContext.restoreGraphicsState()
                guard let out = ctx.makeImage(),
                      let jpeg = NSBitmapImageRep(cgImage: out).representation(using: .jpeg, properties: [.compressionFactor: quality]) else {
                    return done(.failure(AX.fail(32, "The widget picture couldn't be saved.")))
                }
                done(.success([
                    "image": jpeg.base64EncodedString(), "width": W, "height": H,
                    "names": listed.map { $0["name"] as? String ?? "" }, "widgets": listed,
                    "missing": items.count - shown.count, "fallbacks": fallbacks,
                ]))
            }
        }
    }
}

// MARK: - Command loop

let voice = Voice()
let axQueue = DispatchQueue(label: "watson.ax")

func micStatus() -> String {
    switch AVCaptureDevice.authorizationStatus(for: .audio) {
    case .authorized: return "granted"
    case .denied: return "denied"
    case .restricted: return "restricted"
    default: return "unknown"
    }
}

func speechStatus() -> String {
    switch SFSpeechRecognizer.authorizationStatus() {
    case .authorized: return "granted"
    case .denied: return "denied"
    case .restricted: return "restricted"
    default: return "unknown"
    }
}

// MARK: - Location

/// Where the Mac is, for weather and local answers: one fix at kilometre accuracy, then the city from
/// Apple's reverse geocoder. Never asks on its own (setup and Settings do); never logs coordinates.
final class Locator: NSObject, CLLocationManagerDelegate {
    let manager = CLLocationManager()
    private let geocoder = CLGeocoder()
    private var waiters: [([String: Any]?, String?) -> Void] = []
    private var authWaiters: [() -> Void] = []
    private var timer: DispatchWorkItem?
    private var lastStatus: String?

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyKilometer
    }

    var status: String {
        switch manager.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse: return "granted"
        case .denied: return "denied"
        case .restricted: return "restricted"
        case .notDetermined: return "unknown"
        // Any newer "allowed" kind macOS may add counts as allowed; only "not asked yet" is unknown.
        @unknown default: return "granted"
        }
    }

    /// macOS's own prompt (only when it was never answered); calls back once it is answered.
    func ask(_ done: @escaping () -> Void) {
        guard manager.authorizationStatus == .notDetermined else { done(); return }
        authWaiters.append(done)
        manager.requestWhenInUseAuthorization()
        DispatchQueue.main.asyncAfter(deadline: .now() + 90) { [weak self] in self?.flushAuth() }
    }

    private func flushAuth() {
        let w = authWaiters
        authWaiters = []
        w.forEach { $0() }
    }

    func locationManagerDidChangeAuthorization(_ m: CLLocationManager) {
        let s = status
        if lastStatus != nil && lastStatus != s { emit(["ev": "location", "status": s]); log("location \(s)") }
        lastStatus = s
        if m.authorizationStatus != .notDetermined { flushAuth() }
    }

    func get(timeout: Double, _ done: @escaping ([String: Any]?, String?) -> Void) {
        switch manager.authorizationStatus {
        case .denied, .restricted: done(nil, "denied"); return
        case .notDetermined: done(nil, "not allowed"); return
        default: break
        }
        waiters.append(done)
        if waiters.count > 1 { return }
        let t = DispatchWorkItem { [weak self] in
            self?.manager.stopUpdatingLocation()
            self?.finish(nil, "timeout")
        }
        timer = t
        DispatchQueue.main.asyncAfter(deadline: .now() + timeout, execute: t)
        manager.requestLocation()
    }

    private func finish(_ data: [String: Any]?, _ error: String?) {
        timer?.cancel()
        timer = nil
        let w = waiters
        waiters = []
        w.forEach { $0(data, error) }
    }

    func locationManager(_ m: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let loc = locations.last, !waiters.isEmpty else { return }
        timer?.cancel()
        var data: [String: Any] = ["lat": loc.coordinate.latitude, "lon": loc.coordinate.longitude, "city": ""]
        // The city comes from Apple's geocoder (a network call); without it, the coordinates still work.
        let fallback = DispatchWorkItem { [weak self] in self?.finish(data, nil) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 6, execute: fallback)
        geocoder.reverseGeocodeLocation(loc) { marks, _ in
            DispatchQueue.main.async {
                fallback.cancel()
                if let p = marks?.first {
                    data["city"] = p.locality ?? p.subAdministrativeArea ?? p.name ?? ""
                    data["region"] = p.administrativeArea ?? ""
                    data["country"] = p.country ?? ""
                    data["countryCode"] = p.isoCountryCode ?? ""
                    if let tz = p.timeZone?.identifier { data["timeZone"] = tz }
                }
                self.finish(data, nil)
            }
        }
    }

    func locationManager(_ m: CLLocationManager, didFailWithError error: Error) {
        let code = (error as NSError).code
        finish(nil, code == CLError.denied.rawValue ? "denied" : "unavailable")
    }
}
let locator = Locator()

func permissions() -> [String: Any] {
    [
        "microphone": micStatus(),
        "speech": speechStatus(),
        "accessibility": AXIsProcessTrusted(),
        "calendar": Apple.status(.event),
        "reminders": Apple.status(.reminder),
        // Only for screenshots, asked for the first time one is taken (or from Settings).
        "screenRecording": CGPreflightScreenCaptureAccess() ? "granted" : "unknown",
        "location": locator.status,
        // Only for the Fn / Globe hold-to-talk key.
        "inputMonitoring": CGPreflightListenEventAccess(),
    ]
}

func date(_ v: Any?) -> Date? {
    guard let n = v as? Double else { return nil }
    return Date(timeIntervalSince1970: n)
}

// MARK: - Audio probe (diagnostics)

/// Tries several audio-engine set-ups, each on a fresh engine, and reports which ones start.
/// Used to find out why voice processing (echo cancellation) fails on a given Mac.
func audioProbe(only: Int?) -> [[String: Any]] {
    func attempt(_ name: String, _ setup: (AVAudioEngine) throws -> Void) -> [String: Any] {
        let e = AVAudioEngine()
        var result: [String: Any] = ["name": name]
        do {
            try setup(e)
            e.prepare()
            try e.start()
            let f = e.inputNode.outputFormat(forBus: 0)
            result["ok"] = true
            result["format"] = "\(Int(f.sampleRate)) Hz \(f.channelCount) ch"
            result["vp"] = e.inputNode.isVoiceProcessingEnabled
        } catch {
            result["ok"] = false
            result["error"] = "\((error as NSError).domain) \((error as NSError).code)"
        }
        e.inputNode.removeTap(onBus: 0)
        e.stop()
        return result
    }
    let tap: (AVAudioEngine) -> Void = { e in
        let f = e.inputNode.outputFormat(forBus: 0)
        e.inputNode.installTap(onBus: 0, bufferSize: 1024, format: f) { _, _ in }
    }
    let mono24 = AVAudioFormat(standardFormatWithSampleRate: 24_000, channels: 1)!
    let mono48 = AVAudioFormat(standardFormatWithSampleRate: 48_000, channels: 1)!
    let stereo48 = AVAudioFormat(standardFormatWithSampleRate: 48_000, channels: 2)!
    func player(_ e: AVAudioEngine, to node: AVAudioNode, format: AVAudioFormat?) {
        let p = AVAudioPlayerNode(); e.attach(p); e.connect(p, to: node, format: format)
    }
    // Two more set-ups were tried on macOS 27 / M1 and are deliberately left out: connecting a
    // player before enabling voice processing, and a player straight into the output node. Both
    // made engine.start() hang, and killing the hung process left coreaudiod unable to start any
    // input until it was reset. Never add a set-up here that hasn't been tried by hand first.
    let variants: [(String, (AVAudioEngine) throws -> Void)] = [
        ("0 vp + player->mixer 24k mono (current)", { e in try e.inputNode.setVoiceProcessingEnabled(true); player(e, to: e.mainMixerNode, format: mono24); tap(e) }),
        ("2 vp + player->mixer 48k mono", { e in try e.inputNode.setVoiceProcessingEnabled(true); player(e, to: e.mainMixerNode, format: mono48); tap(e) }),
        ("3 vp + player->mixer 48k stereo", { e in try e.inputNode.setVoiceProcessingEnabled(true); player(e, to: e.mainMixerNode, format: stereo48); tap(e) }),
        ("5 vp both nodes + player->mixer 24k", { e in try e.inputNode.setVoiceProcessingEnabled(true); try e.outputNode.setVoiceProcessingEnabled(true); player(e, to: e.mainMixerNode, format: mono24); tap(e) }),
        ("6 vp + player->mixer, no tap", { e in try e.inputNode.setVoiceProcessingEnabled(true); player(e, to: e.mainMixerNode, format: mono24) }),
        ("7 vp + input->mixer(vol 0) + player", { e in
            try e.inputNode.setVoiceProcessingEnabled(true)
            let mix = AVAudioMixerNode(); e.attach(mix)
            e.connect(e.inputNode, to: mix, format: e.inputNode.outputFormat(forBus: 0)); mix.outputVolume = 0
            e.connect(mix, to: e.mainMixerNode, format: nil)
            player(e, to: e.mainMixerNode, format: mono24)
        }),
    ]
    if let only {
        guard only >= 0 && only < variants.count else { return [] }
        return [attempt(variants[only].0, variants[only].1)]
    }
    return variants.map { attempt($0.0, $0.1) }
}

/// Echo test: says a sentence through the speakers (a separate path from the mic) while
/// recognizing what the mic hears, with or without voice processing on the mic engine.
/// If echo cancellation works across engines, the transcript with vp=true stays (nearly) empty.
final class EchoTest: NSObject, AVSpeechSynthesizerDelegate, @unchecked Sendable {
    let engine = AVAudioEngine()
    let synth = AVSpeechSynthesizer()
    var request: SFSpeechAudioBufferRecognitionRequest?
    var task: SFSpeechRecognitionTask?
    var text = ""
    var recError = ""
    let peak = Locked<Float>(0)
    let peakWhileSpeaking = Locked<Float>(0)
    let speaking = Locked<Bool>(false)
    var spoke = false

    func speechSynthesizer(_ s: AVSpeechSynthesizer, didStart u: AVSpeechUtterance) { speaking.set(true) }
    func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) { speaking.set(false); spoke = true }

    func run(vp: Bool, done: @escaping ([String: Any]) -> Void) {
        let recFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false)!
        do {
            if vp { try engine.inputNode.setVoiceProcessingEnabled(true) }
            let inFormat = engine.inputNode.outputFormat(forBus: 0)
            guard let conv = AVAudioConverter(from: inFormat, to: recFormat) else { throw NSError(domain: "no converter", code: 0) }
            if inFormat.channelCount > 1 { conv.channelMap = [0] }
            let req = SFSpeechAudioBufferRecognitionRequest()
            req.shouldReportPartialResults = true
            req.requiresOnDeviceRecognition = true
            request = req
            synth.delegate = self
            engine.inputNode.installTap(onBus: 0, bufferSize: 1024, format: inFormat) { [weak self] buffer, _ in
                if let self, let ch = buffer.floatChannelData?[0] {
                    var m: Float = 0
                    for i in 0..<Int(buffer.frameLength) { m = max(m, abs(ch[i])) }
                    if m > self.peak.get() { self.peak.set(m) }
                    if self.speaking.get() && m > self.peakWhileSpeaking.get() { self.peakWhileSpeaking.set(m) }
                }
                let cap = AVAudioFrameCount(Double(buffer.frameLength) * 16_000 / inFormat.sampleRate) + 64
                guard let out = AVAudioPCMBuffer(pcmFormat: recFormat, frameCapacity: cap) else { return }
                var fed = false
                conv.convert(to: out, error: nil) { _, st in
                    if fed { st.pointee = .noDataNow; return nil }
                    fed = true; st.pointee = .haveData; return buffer
                }
                if out.frameLength > 0 { req.append(out) }
            }
            engine.prepare()
            try engine.start()
            let rec = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
            if rec?.isAvailable != true { recError = "recognizer unavailable" }
            task = rec?.recognitionTask(with: req) { [weak self] r, e in
                if let t = r?.bestTranscription.formattedString { self?.text = t }
                if let e { self?.recError = e.localizedDescription }
            }
        } catch {
            done(["vp": vp, "error": "\(error)"]); return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) {
            let u = AVSpeechUtterance(string: "The quick brown fox jumps over the lazy dog, and the five boxing wizards jump quickly.")
            self.synth.speak(u)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) {
            self.request?.endAudio()
            self.engine.inputNode.removeTap(onBus: 0)
            self.engine.stop()
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                self.task?.cancel()
                done(["vp": vp, "heard": self.text, "spoke": self.spoke, "peak": self.peak.get(), "peakWhileSpeaking": self.peakWhileSpeaking.get(), "recError": self.recError, "format": "\(self.engine.inputNode.outputFormat(forBus: 0))"])
            }
        }
    }
}
var echoTest: EchoTest?

// MARK: - Hold to talk

/// Watches one modifier key (Fn/Globe, Right Option or Right Command) with a listen-only event tap:
/// it never blocks or changes a key, it only reports down/up (and "other" when another key is
/// pressed while it's held, i.e. a shortcut, not talking). Needs Input Monitoring; without it the tap
/// can't be made, Watson is told once, and the helper tries again every few seconds.
enum HoldKey {
    static var key = ""
    static var tap: CFMachPort?
    static var source: CFRunLoopSource?
    static var down = false
    static var retry: Timer?
    static var told = false

    static var keyCode: Int64 { key == "fn" ? 63 : key == "rightOption" ? 61 : key == "rightCommand" ? 54 : -1 }

    static func want(_ k: String) {
        guard k != key || (tap == nil && !k.isEmpty) else { return }
        stop()
        key = ["fn", "rightOption", "rightCommand"].contains(k) ? k : ""
        told = false
        guard !key.isEmpty else { return }
        if !start() {
            retry = Timer.scheduledTimer(withTimeInterval: 4, repeats: true) { t in
                if key.isEmpty || start() { t.invalidate(); retry = nil }
            }
        }
    }

    static func start() -> Bool {
        let mask = CGEventMask((1 << CGEventType.flagsChanged.rawValue) | (1 << CGEventType.keyDown.rawValue))
        guard let t = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .tailAppendEventTap, options: .listenOnly, eventsOfInterest: mask, callback: holdKeyTap, userInfo: nil) else {
            if !told {
                told = true
                _ = CGRequestListenEventAccess()
                log("hold key: no event tap (Input Monitoring is off)")
                emit(["ev": "ptt.unavailable", "reason": "inputMonitoring"])
            }
            return false
        }
        tap = t
        source = CFMachPortCreateRunLoopSource(nil, t, 0)
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: t, enable: true)
        log("hold key: watching \(key)")
        return true
    }

    static func stop() {
        retry?.invalidate()
        retry = nil
        if let t = tap {
            CGEvent.tapEnable(tap: t, enable: false)
            if let s = source { CFRunLoopRemoveSource(CFRunLoopGetMain(), s, .commonModes) }
            CFMachPortInvalidate(t)
        }
        tap = nil
        source = nil
        if down { emit(["ev": "ptt", "state": "up"]) }
        down = false
    }

    static func handle(_ type: CGEventType, _ event: CGEvent) {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            if let t = tap { CGEvent.tapEnable(tap: t, enable: true) }
            return
        }
        if type == .keyDown {
            if down { emit(["ev": "ptt", "state": "other"]) }
            return
        }
        guard type == .flagsChanged else { return }
        let code = event.getIntegerValueField(.keyboardEventKeycode)
        guard code == keyCode else {
            // Another modifier while the key is held (⌥⇧…): a shortcut, not talking.
            if down { emit(["ev": "ptt", "state": "other"]) }
            return
        }
        let raw = event.flags.rawValue
        // The right-hand keys by their device bits, so the left one never counts.
        let isDown: Bool
        switch key {
        case "fn": isDown = event.flags.contains(.maskSecondaryFn)
        case "rightOption": isDown = raw & 0x40 != 0
        case "rightCommand": isDown = raw & 0x10 != 0
        default: return
        }
        guard isDown != down else { return }
        down = isDown
        emit(["ev": "ptt", "state": isDown ? "down" : "up"])
    }
}

/// Option + Command pressed together and let go with nothing else (`combo.watch`): opens Watson's toolbox. A listen-only
/// event tap (Input Monitoring, like hold to talk); any other key, a click or a third modifier in between cancels it, so
/// ⌥⌘-shortcuts in other apps never open it.
enum ComboKey {
    static var tap: CFMachPort?
    static var source: CFRunLoopSource?
    static var armedAt: Date?
    static var spoiled = false
    static var retry: Timer?
    static var told = false

    static func want(_ on: Bool) {
        if on == (tap != nil || retry != nil) { return }
        stop()
        guard on else { return }
        if !start() {
            retry = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { t in
                if start() { t.invalidate(); retry = nil }
            }
        }
    }

    static func start() -> Bool {
        let mask = CGEventMask((1 << CGEventType.flagsChanged.rawValue) | (1 << CGEventType.keyDown.rawValue) | (1 << CGEventType.leftMouseDown.rawValue) | (1 << CGEventType.rightMouseDown.rawValue))
        guard let t = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .tailAppendEventTap, options: .listenOnly, eventsOfInterest: mask, callback: comboTap, userInfo: nil) else {
            if !told {
                told = true
                _ = CGRequestListenEventAccess()
                log("option+command: no event tap (Input Monitoring is off)")
                emit(["ev": "combo.unavailable", "reason": "inputMonitoring"])
            }
            return false
        }
        tap = t
        source = CFMachPortCreateRunLoopSource(nil, t, 0)
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: t, enable: true)
        return true
    }

    static func stop() {
        retry?.invalidate()
        retry = nil
        if let t = tap {
            CGEvent.tapEnable(tap: t, enable: false)
            if let s = source { CFRunLoopRemoveSource(CFRunLoopGetMain(), s, .commonModes) }
            CFMachPortInvalidate(t)
        }
        tap = nil
        source = nil
        armedAt = nil
    }

    static func handle(_ type: CGEventType, _ event: CGEvent) {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            if let t = tap { CGEvent.tapEnable(tap: t, enable: true) }
            return
        }
        if type != .flagsChanged {
            if armedAt != nil { spoiled = true }
            return
        }
        let mods = event.flags.intersection([.maskCommand, .maskAlternate, .maskShift, .maskControl, .maskSecondaryFn])
        if mods == [.maskCommand, .maskAlternate] {
            if armedAt == nil { armedAt = Date(); spoiled = false }
        } else if mods.isEmpty {
            if let at = armedAt, !spoiled, Date().timeIntervalSince(at) < 0.8 { emit(["ev": "combo", "name": "optcmd"]) }
            armedAt = nil
        } else if mods.contains(.maskShift) || mods.contains(.maskControl) || mods.contains(.maskSecondaryFn) {
            if armedAt != nil { spoiled = true }
        }
    }
}

let comboTap: CGEventTapCallBack = { _, type, event, _ in
    ComboKey.handle(type, event)
    return Unmanaged.passUnretained(event)
}

let holdKeyTap: CGEventTapCallBack = { _, type, event, _ in
    HoldKey.handle(type, event)
    return Unmanaged.passUnretained(event)
}

/// Screenshots need Screen Recording. The first time, macOS asks and adds Watson to the list in
/// System Settings; until it's on, the request fails with a plain explanation.
func screenRecordingAllowed(_ id: String?, ask: Bool = true) -> Bool {
    if CGPreflightScreenCaptureAccess() { return true }
    // A live view polls: it never asks (macOS would show its prompt every second); the user turns it on from the card.
    if ask { _ = CGRequestScreenCaptureAccess() }
    reply(id, ok: false, error: "Watson needs Screen Recording permission to take a screenshot. Turn it on in System Settings → Privacy & Security → Screen & System Audio Recording → Watson, then ask again.")
    return false
}

// MARK: - Recording a lecture or a call (transcribed on this Mac)

/// Records the room (the mic) and, for calls, what the Mac plays (Zoom, Meet: everyone else on the
/// call) and turns each into text on this Mac with SpeechTranscriber. No audio is kept or sent:
/// only finished sentences leave the helper, as `{ev:"record.text"}`. The mic is read through
/// AVCaptureSession, never Watson's own talking engine, so the two never fight over it.
@available(macOS 26.0, *)
final class RecordPipe: @unchecked Sendable {
    let src: String
    let started: Date
    private let transcriber: SpeechTranscriber
    private let analyzer: SpeechAnalyzer
    private let builder: AsyncStream<AnalyzerInput>.Continuation
    private let input: AsyncStream<AnalyzerInput>
    private var format: AVAudioFormat?
    private var converter: AVAudioConverter?
    private var reader: Task<Void, Never>?
    private let lock = NSLock()
    private var closed = false
    var words = 0

    init(src: String, locale: String) {
        self.src = src
        started = Date()
        transcriber = SpeechTranscriber(locale: Locale(identifier: locale), transcriptionOptions: [], reportingOptions: [], attributeOptions: [.audioTimeRange])
        analyzer = SpeechAnalyzer(modules: [transcriber])
        (input, builder) = AsyncStream<AnalyzerInput>.makeStream()
    }

    /// Gets the on-device model (downloaded once by macOS if missing) and starts listening.
    func start() async throws {
        if let req = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
            emit(["ev": "record.state", "state": "downloading"])
            try await req.downloadAndInstall()
        }
        format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber])
        try await analyzer.start(inputSequence: input)
        let src = self.src, t0 = started, results = transcriber.results
        reader = Task { [weak self] in
            do {
                for try await r in results {
                    let text = String(r.text.characters).trimmingCharacters(in: .whitespacesAndNewlines)
                    guard !text.isEmpty else { continue }
                    self?.words += text.split(separator: " ").count
                    let at = r.range.start.seconds.isFinite ? r.range.start.seconds : Date().timeIntervalSince(t0)
                    emit(["ev": "record.text", "src": src, "text": text, "at": at])
                }
            } catch {
                log("record \(src): transcription stopped: \(error.localizedDescription)")
            }
        }
    }

    /// One captured piece of sound, in whatever format it came: converted to the model's format.
    func append(_ buffer: AVAudioPCMBuffer) {
        lock.lock(); defer { lock.unlock() }
        guard !closed, let format else { return }
        if converter == nil || converter?.inputFormat != buffer.format { converter = AVAudioConverter(from: buffer.format, to: format) }
        guard let converter else { return }
        let ratio = format.sampleRate / buffer.format.sampleRate
        guard let out = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 64) else { return }
        var fed = false
        var err: NSError?
        converter.convert(to: out, error: &err) { _, status in
            if fed { status.pointee = .noDataNow; return nil }
            fed = true
            status.pointee = .haveData
            return buffer
        }
        if err == nil, out.frameLength > 0 { builder.yield(AnalyzerInput(buffer: out)) }
    }

    /// No more sound: the last sentences are finished and sent before this returns.
    func finish() async {
        lock.withLock { closed = true }
        builder.finish()
        try? await analyzer.finalizeAndFinishThroughEndOfInput()
        await reader?.value
    }
}

/// The recording's sound, saved as AAC (.m4a) on this Mac: the room, or a call mixed with your mic.
/// Also reports how loud it is (`{ev:"record.level"}`, ~12 a second) for the pill's waves.
@available(macOS 26.0, *)
final class AudioOut: @unchecked Sendable {
    private var file: AVAudioFile?
    private let fmt = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 48_000, channels: 1, interleaved: false)!
    private var conv: [String: AVAudioConverter] = [:]
    private var fifo: [String: [Float]] = [:]
    private let sources: [String]
    private let lock = NSLock()
    private var lastLevel = Date.distantPast

    init(path: String?, sources: [String]) {
        self.sources = sources
        for s in sources { fifo[s] = [] }
        guard let path else { return }
        let settings: [String: Any] = [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 48_000, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 64_000]
        do { file = try AVAudioFile(forWriting: URL(fileURLWithPath: path), settings: settings, commonFormat: .pcmFormatFloat32, interleaved: false) } catch {
            log("record: the sound can't be saved: \(error.localizedDescription)")
        }
    }

    func push(_ src: String, _ buffer: AVAudioPCMBuffer) {
        lock.lock(); defer { lock.unlock() }
        if conv[src] == nil || conv[src]?.inputFormat != buffer.format { conv[src] = AVAudioConverter(from: buffer.format, to: fmt) }
        guard let c = conv[src], let out = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: AVAudioFrameCount(Double(buffer.frameLength) * fmt.sampleRate / buffer.format.sampleRate) + 64) else { return }
        var fed = false
        var err: NSError?
        c.convert(to: out, error: &err) { _, status in
            if fed { status.pointee = .noDataNow; return nil }
            fed = true
            status.pointee = .haveData
            return buffer
        }
        guard err == nil, out.frameLength > 0, let ch = out.floatChannelData?[0] else { return }
        let samples = Array(UnsafeBufferPointer(start: ch, count: Int(out.frameLength)))
        // How loud: the mic for a lecture, either side for a call.
        if Date().timeIntervalSince(lastLevel) > 0.08 {
            lastLevel = Date()
            var sum: Float = 0
            for x in samples { sum += x * x }
            let rms = (sum / Float(max(1, samples.count))).squareRoot()
            // As the ear hears it: -55 dB is silence, -15 dB is loud speech.
            let db = 20 * log10(max(rms, 1e-6))
            emit(["ev": "record.level", "value": Double(max(0, min(1, (db + 55) / 40)))])
        }
        fifo[src, default: []].append(contentsOf: samples)
        drain(final: false)
    }

    /// Writes what's ready: one source as it comes; two mixed, sample by sample (a side that's silent for
    /// two seconds, like a call with nothing playing, goes on alone).
    private func drain(final: Bool) {
        guard file != nil else { for s in sources { fifo[s] = [] }; return }
        if sources.count == 1, let s = sources.first {
            write(fifo[s] ?? [])
            fifo[s] = []
            return
        }
        let a = fifo["mic"] ?? [], b = fifo["call"] ?? []
        let n = min(a.count, b.count)
        if n > 0 {
            var mixed = [Float](repeating: 0, count: n)
            for i in 0..<n { mixed[i] = max(-1, min(1, (a[i] + b[i]) * 0.8)) }
            write(mixed)
        }
        var restA = Array(a.dropFirst(n)), restB = Array(b.dropFirst(n))
        if final || restA.count > 96_000 { write(restA.map { $0 * 0.8 }); restA = [] }
        if final || restB.count > 96_000 { write(restB.map { $0 * 0.8 }); restB = [] }
        fifo["mic"] = restA
        fifo["call"] = restB
    }

    private func write(_ samples: [Float]) {
        guard let file, !samples.isEmpty, let buf = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: AVAudioFrameCount(samples.count)) else { return }
        buf.frameLength = AVAudioFrameCount(samples.count)
        samples.withUnsafeBufferPointer { p in buf.floatChannelData?[0].update(from: p.baseAddress!, count: samples.count) }
        do { try file.write(from: buf) } catch { log("record: writing the sound failed: \(error.localizedDescription)") }
    }

    /// The rest is written and the file closed (AVAudioFile finishes the .m4a when released).
    func finish() {
        lock.lock(); defer { lock.unlock() }
        drain(final: true)
        file = nil
    }
}

/// A CMSampleBuffer of audio (from the mic or ScreenCaptureKit) as an AVAudioPCMBuffer.
/// Formats AVAudioPCMBuffer can't hold (seen: the M1 mic's 3-channel layout crashed its init) are skipped.
func pcmBuffer(_ sample: CMSampleBuffer) -> AVAudioPCMBuffer? {
    guard let desc = CMSampleBufferGetFormatDescription(sample),
          let asbd = CMAudioFormatDescriptionGetStreamBasicDescription(desc),
          asbd.pointee.mFormatID == kAudioFormatLinearPCM,
          (1...2).contains(asbd.pointee.mChannelsPerFrame),
          let format = AVAudioFormat(streamDescription: asbd) else { return nil }
    let frames = AVAudioFrameCount(CMSampleBufferGetNumSamples(sample))
    guard frames > 0, let buf = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames) else { return nil }
    buf.frameLength = frames
    let status = CMSampleBufferCopyPCMDataIntoAudioBufferList(sample, at: 0, frameCount: Int32(frames), into: buf.mutableAudioBufferList)
    return status == noErr ? buf : nil
}

@available(macOS 26.0, *)
final class Recorder: NSObject, AVCaptureAudioDataOutputSampleBufferDelegate, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    private var session: AVCaptureSession?
    private var stream: SCStream?
    private var mic: RecordPipe?
    private var call: RecordPipe?
    private var sound: AudioOut?
    private let queue = DispatchQueue(label: "watson.record")
    var startedAt: Date?

    var running: Bool { startedAt != nil }

    /// mic: the room (a lecture, your own voice on a call); system: what the Mac plays (the call).
    func start(mic useMic: Bool, system: Bool, locale: String, audio: String?) async throws {
        guard !running else { return }
        sound = AudioOut(path: audio, sources: (system ? ["call"] : []) + (useMic ? ["mic"] : []))
        guard SpeechTranscriber.isAvailable else {
            throw NSError(domain: "watson", code: 40, userInfo: [NSLocalizedDescriptionKey: "On-device transcription isn't available on this Mac."])
        }
        guard await SpeechTranscriber.supportedLocales.contains(where: { $0.identifier(.bcp47) == Locale(identifier: locale).identifier(.bcp47) }) || locale.hasPrefix("en") else {
            throw NSError(domain: "watson", code: 41, userInfo: [NSLocalizedDescriptionKey: "Transcribing \(locale) on this Mac isn't supported yet."])
        }
        if system {
            let pipe = RecordPipe(src: "call", locale: locale)
            try await pipe.start()
            call = pipe
            do { try await startSystemAudio() } catch {
                call = nil
                await pipe.finish()
                throw error
            }
        }
        if useMic {
            let pipe = RecordPipe(src: "mic", locale: locale)
            try await pipe.start()
            mic = pipe
            try startMic()
        }
        startedAt = Date()
    }

    private func startMic() throws {
        guard let device = AVCaptureDevice.default(for: .audio) else {
            throw NSError(domain: "watson", code: 42, userInfo: [NSLocalizedDescriptionKey: "There's no microphone to record with."])
        }
        let s = AVCaptureSession()
        let input = try AVCaptureDeviceInput(device: device)
        guard s.canAddInput(input) else { throw NSError(domain: "watson", code: 43, userInfo: [NSLocalizedDescriptionKey: "The microphone is busy."]) }
        s.addInput(input)
        let out = AVCaptureAudioDataOutput()
        // Plain mono float, whatever the mic's own layout (the M1 mic has 3 channels).
        out.audioSettings = [
            AVFormatIDKey: kAudioFormatLinearPCM,
            AVLinearPCMBitDepthKey: 32,
            AVLinearPCMIsFloatKey: true,
            AVLinearPCMIsNonInterleaved: true,
            AVNumberOfChannelsKey: 1,
            AVSampleRateKey: 48_000,
        ]
        out.setSampleBufferDelegate(self, queue: queue)
        guard s.canAddOutput(out) else { throw NSError(domain: "watson", code: 43, userInfo: [NSLocalizedDescriptionKey: "The microphone is busy."]) }
        s.addOutput(out)
        s.startRunning()
        session = s
    }

    private func startSystemAudio() async throws {
        let content: SCShareableContent
        do { content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true) } catch {
            throw NSError(domain: "watson", code: 44, userInfo: [NSLocalizedDescriptionKey: "Recording a call needs Screen & System Audio Recording for Watson (System Settings → Privacy & Security)."])
        }
        guard let display = content.displays.first else {
            throw NSError(domain: "watson", code: 45, userInfo: [NSLocalizedDescriptionKey: "There's no display to capture the call's sound from."])
        }
        let filter = SCContentFilter(display: display, excludingWindows: [])
        let config = SCStreamConfiguration()
        config.capturesAudio = true
        config.excludesCurrentProcessAudio = true
        config.sampleRate = 48_000
        config.channelCount = 1
        // Sound only: the picture is the smallest and slowest ScreenCaptureKit allows, and ignored.
        config.width = 2
        config.height = 2
        config.minimumFrameInterval = CMTime(value: 10, timescale: 1)
        config.queueDepth = 3
        let st = SCStream(filter: filter, configuration: config, delegate: self)
        try st.addStreamOutput(self, type: .audio, sampleHandlerQueue: queue)
        try st.addStreamOutput(self, type: .screen, sampleHandlerQueue: queue)
        try await st.startCapture()
        stream = st
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        if let b = pcmBuffer(sampleBuffer) {
            mic?.append(b)
            sound?.push("mic", b)
        }
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .audio, sampleBuffer.isValid, let b = pcmBuffer(sampleBuffer) else { return }
        call?.append(b)
        sound?.push("call", b)
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        log("record: call sound stopped: \(error.localizedDescription)")
        emit(["ev": "record.state", "state": "call-audio-lost"])
    }

    /// Stops capturing, waits for the last sentences, and says how much was heard.
    func stop() async -> [String: Any] {
        session?.stopRunning()
        session = nil
        if let st = stream { try? await st.stopCapture() }
        stream = nil
        let pipes = [mic, call].compactMap { $0 }
        sound?.finish()
        sound = nil
        for p in pipes { await p.finish() }
        let seconds = startedAt.map { Date().timeIntervalSince($0) } ?? 0
        let words = pipes.reduce(0) { $0 + $1.words }
        mic = nil
        call = nil
        startedAt = nil
        return ["seconds": seconds, "words": words]
    }
}

var recorderBox: AnyObject?

func handle(_ msg: [String: Any]) {
    let id = msg["id"] as? String
    let cmd = msg["cmd"] as? String ?? ""
    // Watson's own pasting is not the user's copying. Only the commands that write the clipboard quiet the watcher:
    // read-only ones (ax.snapshot every few seconds while a chat is watched) used to hide most real copies for hours.
    if ["ax.send", "ax.insert", "ax.edit", "ax.copyLast", "ax.fileDialog", "form.fill"].contains(cmd) { ClipboardWatch.axAt = Date() }
    switch cmd {
    case "configure":
        if let l = msg["locale"] as? String { voice.locale = l }
        if let a = msg["altLocale"] as? String { voice.altLocale = a }
        if let v = msg["voiceId"] as? String { voice.voiceId = v.isEmpty ? nil : v }
        if let r = msg["rate"] as? Double { voice.rate = Float(r) }
        if let e = msg["echoCancellation"] as? Bool { voice.echoCancellation = e }
        if let v = msg["vocabulary"] as? [String] { voice.vocabulary = v.filter { !$0.isEmpty } }
        if let g = msg["voiceGender"] as? String { voice.gender = g }
        reply(id)
    case "listen.start":
        do { try voice.startListening(silence: msg["silence"] as? Double, punctuation: msg["punctuation"] as? Bool ?? true, echo: msg["echo"] as? Bool ?? true); reply(id, data: ["session": voice.session, "echo": voice.echoOn]) }
        catch { reply(id, ok: false, error: error.localizedDescription); emit(["ev": "error", "message": error.localizedDescription]) }
    case "listen.stop":
        voice.stopGracefully()
        reply(id)
    case "listen.silence":
        // A longer pause for this listen (Watson just asked a question: an answer takes thought).
        if let v = msg["silence"] as? Double, v > 0 { voice.silenceSeconds = v }
        reply(id)
    case "listen.cancel":
        voice.endRecognition(cancel: true)
        reply(id)
    case "keys.send":
        // Video keys (YouTube's J/K/L, arrows) for a browser tab: sent to that app only (its process), never typed into
        // whatever is in front. Only key codes from the list below; no text.
        let bid = msg["bundleId"] as? String ?? ""
        let codes = (msg["keys"] as? [[String: Any]]) ?? []
        guard let app = NSRunningApplication.runningApplications(withBundleIdentifier: bid).first else {
            reply(id, ok: false, error: "That browser isn't open."); break
        }
        let allowed: Set<Int> = [3, 37, 38, 40, 43, 45, 46, 47, 123, 124]
        let src = CGEventSource(stateID: .hidSystemState)
        for k in codes.prefix(12) {
            guard let c = k["code"] as? Int, allowed.contains(c) else { continue }
            let down = CGEvent(keyboardEventSource: src, virtualKey: CGKeyCode(c), keyDown: true)
            let up = CGEvent(keyboardEventSource: src, virtualKey: CGKeyCode(c), keyDown: false)
            if k["shift"] as? Bool == true { down?.flags = .maskShift; up?.flags = .maskShift }
            down?.postToPid(app.processIdentifier)
            up?.postToPid(app.processIdentifier)
            usleep(60_000)
        }
        reply(id)
    case "wake.music":
        voice.gateBypass = msg["on"] as? Bool ?? false
        reply(id)
    case "front.guard":
        // For the next few seconds Spotify (starting a song) is kept out of your way: if it comes to the front, the app you
        // were in goes back in front, and if it was hidden or not open, any window it shows is hidden again (a cold start
        // can unhide itself several times). A click of yours on it (mouse held) ends the guard, so it stays.
        // Answers at once; never types.
        let bid = msg["bundleId"] as? String ?? "com.spotify.client"
        let secs = min(max(msg["seconds"] as? Double ?? 6, 1), 25)
        let front = NSWorkspace.shared.frontmostApplication
        let target = NSRunningApplication.runningApplications(withBundleIdentifier: bid).first
        // Hidden or not open = it goes back out of sight; a Spotify window you had open behind your app stays.
        let wasHidden = target?.isHidden ?? true
        let until = Date().addingTimeInterval(secs)
        var bounces = 0
        func tick() {
            let app = NSRunningApplication.runningApplications(withBundleIdentifier: bid).first
            if app?.isActive == true, NSEvent.pressedMouseButtons != 0 { return } // you clicked it: leave it
            if let app {
                if app.isActive, let f = front, f.bundleIdentifier != bid, bounces < 6 {
                    bounces += 1
                    f.activate()
                    if wasHidden { app.hide() }
                } else if wasHidden && !app.isHidden && !app.isActive {
                    app.hide()
                }
            }
            if Date() < until { DispatchQueue.main.asyncAfter(deadline: .now() + 0.08, execute: tick) }
        }
        tick()
        reply(id)
    case "mic.hold":
        // On for a live conversation, off when it ends (then the mic is let go as usual).
        voice.micHeld = msg["on"] as? Bool ?? false
        if !voice.micHeld && !voice.listening { voice.scheduleEngineStop() }
        reply(id)
    case "wake.start":
        if let names = msg["names"] as? [String] { Voice.setAgentNames(names) }
        voice.startWake()
        reply(id)
    case "wake.stop":
        voice.wakeWanted = false
        voice.disarmGate()
        if voice.wakeMode { voice.endRecognition(cancel: true) }
        voice.scheduleEngineStop()
        reply(id)
    case "speak":
        voice.speak(id: msg["speakId"] as? String ?? UUID().uuidString, text: msg["text"] as? String ?? "")
        reply(id)
    case "speak.audio":
        // Neural voice: the app makes the audio and sends it with speak.audio.data; this holds its place.
        voice.speakAudio(id: msg["speakId"] as? String ?? UUID().uuidString, text: msg["text"] as? String ?? "")
        reply(id)
    case "speak.audio.data":
        let pcm = (msg["pcm"] as? String).flatMap { Data(base64Encoded: $0) }
        voice.audioData(id: msg["speakId"] as? String ?? "", pcm: pcm, sampleRate: msg["sampleRate"] as? Double ?? 24_000, fallback: msg["fallback"] as? Bool == true)
        reply(id)
    case "speak.stop":
        voice.stopSpeaking(reason: "stop")
        reply(id)
    case "voices":
        reply(id, data: voice.voices())
    case "permissions":
        reply(id, data: permissions())
    case "permissions.request":
        if msg["screen"] as? Bool == true, !CGPreflightScreenCaptureAccess() { _ = CGRequestScreenCaptureAccess() }
        let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
        _ = AXIsProcessTrustedWithOptions(options)
        AVCaptureDevice.requestAccess(for: .audio) { _ in
            SFSpeechRecognizer.requestAuthorization { _ in
                DispatchQueue.main.async {
                    Apple.access(.event) { _ in
                        Apple.access(.reminder) { _ in
                            DispatchQueue.main.async { locator.ask { reply(id, data: permissions()) } }
                        }
                    }
                }
            }
        }
    case "permissions.ask":
        // One permission at a time (first-run setup). macOS shows its own prompt, or nothing when it
        // was answered before; the reply says where things stand.
        let finish = { DispatchQueue.main.async { reply(id, data: permissions()) } }
        switch msg["which"] as? String ?? "" {
        case "microphone": AVCaptureDevice.requestAccess(for: .audio) { _ in finish() }
        case "speech": SFSpeechRecognizer.requestAuthorization { _ in finish() }
        case "accessibility":
            _ = AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary)
            finish()
        case "screen":
            if !CGPreflightScreenCaptureAccess() { _ = CGRequestScreenCaptureAccess() }
            finish()
        case "calendar": Apple.access(.event) { _ in Apple.access(.reminder) { _ in finish() } }
        case "location": locator.ask { finish() }
        default: finish()
        }
    case "location.get":
        // City, region, country, time zone and coordinates; only for the app, never logged.
        locator.get(timeout: msg["timeout"] as? Double ?? 10) { data, error in
            if let data { reply(id, data: data) } else { reply(id, ok: false, error: error ?? "unavailable") }
        }
    case "apps.running":
        let apps = NSWorkspace.shared.runningApplications
            .filter { $0.activationPolicy == .regular }
            .compactMap { app -> [String: String]? in
                guard let b = app.bundleIdentifier, let n = app.localizedName else { return nil }
                return ["name": n, "bundleId": b]
            }
        reply(id, data: apps)
    case "drag.save":
        // A drop that reached Watson's page with no file (a screenshot's floating thumbnail is only a promised file): what
        // was dragged, read from the drag itself. A real file = its path; a picture = saved as a PNG in `dir`; a promised
        // file that has landed by now = its path. Nothing else is read.
        let dir = msg["dir"] as? String ?? ""
        let pb = NSPasteboard(name: .drag)
        if let urls = pb.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] {
            let here = urls.map { $0.path }.filter { FileManager.default.fileExists(atPath: $0) }
            if let first = here.first {
                reply(id, data: ["path": first, "paths": Array(here.prefix(10))])
                break
            }
        }
        if let s = pb.string(forType: NSPasteboard.PasteboardType("com.apple.pasteboard.promised-file-url")), let u = URL(string: s), u.isFileURL, FileManager.default.fileExists(atPath: u.path) {
            reply(id, data: ["path": u.path])
            break
        }
        let raw = pb.data(forType: .png) ?? pb.data(forType: .tiff)
        guard let raw, !dir.isEmpty, let rep = NSBitmapImageRep(data: raw), let png = rep.representation(using: .png, properties: [:]) else { reply(id, ok: false, error: "nothing to save"); break }
        try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
        let fmt = DateFormatter()
        fmt.dateFormat = "yyyy-MM-dd 'at' HH.mm.ss"
        let out = (dir as NSString).appendingPathComponent("Screenshot \(fmt.string(from: Date())).png")
        do {
            try png.write(to: URL(fileURLWithPath: out))
            reply(id, data: ["path": out])
        } catch {
            reply(id, ok: false, error: "couldn't save")
        }
    case "app.icon":
        // An app's own icon as a small PNG (read only). NSWorkspace knows the new layered app icons; Electron's
        // getFileIcon returned the blank generic app icon for the system apps on macOS 26+.
        let path = msg["path"] as? String ?? ""
        let px = max(16, min(256, msg["size"] as? Int ?? 64))
        guard path.hasSuffix(".app"), FileManager.default.fileExists(atPath: path) else { reply(id, ok: false, error: "no such app"); break }
        DispatchQueue.main.async {
            let icon = NSWorkspace.shared.icon(forFile: path)
            let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)
            guard let rep else { reply(id, ok: false, error: "no image"); return }
            NSGraphicsContext.saveGraphicsState()
            NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
            icon.draw(in: NSRect(x: 0, y: 0, width: px, height: px), from: .zero, operation: .copy, fraction: 1)
            NSGraphicsContext.restoreGraphicsState()
            guard let png = rep.representation(using: .png, properties: [:]) else { reply(id, ok: false, error: "no image"); return }
            reply(id, data: ["png": png.base64EncodedString()])
        }
    case "apps.installed":
        let ids = msg["bundleIds"] as? [String] ?? []
        reply(id, data: ids.filter { NSWorkspace.shared.urlForApplication(withBundleIdentifier: $0) != nil })
    case "notifications.watch":
        // Turns the banner watch on or off (the app's setting).
        let want = msg["on"] as? Bool ?? true
        DispatchQueue.main.async { want ? NotificationWatch.start() : NotificationWatch.stop() }
        reply(id, data: ["on": want, "trusted": AXIsProcessTrusted()])
    case "notifications.open":
        let key = msg["key"] as? String ?? ""
        DispatchQueue.main.async { reply(id, data: ["opened": NotificationWatch.open(key)]) }
    case "windows.list":
        axQueue.async {
            guard AXIsProcessTrusted() else { reply(id, ok: false, error: "Accessibility permission is off."); return }
            var displays: [[String: Any]] = []
            DispatchQueue.main.sync { displays = Windows.displays() }
            reply(id, data: ["windows": Windows.list(), "displays": displays])
        }
    case "windows.set":
        // Moves windows: [{bundleId, title?, x, y, w, h}], the last one raised (front). Only windows Watson was asked about.
        let items = msg["windows"] as? [[String: Any]] ?? []
        axQueue.async {
            guard AXIsProcessTrusted() else { reply(id, ok: false, error: "Accessibility permission is off."); return }
            var moved: [String] = []
            for (i, w) in items.enumerated() {
                guard let b = w["bundleId"] as? String, let x = w["x"] as? Double, let y = w["y"] as? Double, let ww = w["w"] as? Double, let hh = w["h"] as? Double else { continue }
                if Windows.set(bundleId: b, title: w["title"] as? String, rect: CGRect(x: x, y: y, width: ww, height: hh), raise: i == items.count - 1 || (w["raise"] as? Bool ?? false)) { moved.append(b) }
            }
            reply(id, data: ["moved": moved])
        }
    case "frontmost":
        if let f = AX.frontmost() { reply(id, data: ["bundleId": f.bundleId, "name": f.name]) } else { reply(id, data: [String: String]()) }
    case "browser.default":
        reply(id, data: ["bundleId": AX.defaultBrowser() ?? ""])
    case "ax.snapshot":
        let bundleId = msg["bundleId"] as? String ?? ""
        axQueue.async {
            guard AXIsProcessTrusted() else { reply(id, ok: false, error: "Accessibility permission is off."); return }
            guard let pair = AX.appElement(bundleId) else { reply(id, ok: false, error: "That app isn't open."); return }
            func read() -> [[String: Any]] {
                let deadline = Date().addingTimeInterval(3.5)
                return AX.windows(pair.1).prefix(4).map { w -> [String: Any] in
                    let snap = AX.snapshot(w, deadline: deadline)
                    var row: [String: Any] = ["title": AX.string(w, kAXTitleAttribute) ?? "", "lines": snap.lines, "busy": snap.busy, "buttons": snap.buttons]
                    if let d = snap.fileDialog { row["dialog"] = ["kind": "file", "title": d] }
                    return row
                }
            }
            var wins = read()
            // Chromium apps fill their tree a moment after accessibility is switched on.
            if wins.allSatisfy({ ($0["lines"] as? [String])?.isEmpty ?? true }) {
                usleep(900_000)
                wins = read()
            }
            reply(id, data: ["windows": wins])
        }
    case "ax.inputs":
        let bundleId = msg["bundleId"] as? String ?? ""
        axQueue.async {
            guard let pair = AX.appElement(bundleId) else { reply(id, ok: false, error: "That app isn't open."); return }
            usleep(800_000)
            let main = AX.mainWindow(pair.1)
            let wins = AX.windows(pair.1).prefix(6).map { w -> [String: Any] in
                ["title": AX.string(w, kAXTitleAttribute) ?? "", "main": main.map { CFEqual($0, w) } ?? false, "editables": AX.editables(w)]
            }
            let chosen = main.flatMap { AX.findInput($0) }
            reply(id, data: ["windows": wins, "chosen": chosen.map { el -> String in
                "\(AX.string(el, kAXRoleAttribute) ?? "") \"\(AX.string(el, "AXPlaceholderValue") ?? AX.string(el, kAXDescriptionAttribute) ?? "")\""
            } ?? "none"])
        }
    case "form.read":
        // Read only: the front window's form fields (labels, kinds, values; never a password's value) and buttons.
        let bundleId = msg["bundleId"] as? String ?? ""
        axQueue.async {
            do { reply(id, data: try Forms.read(bundleId)) } catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "form.fill":
        // Fills the given fields; never presses a button (form.submit does, after the user's OK).
        let bundleId = msg["bundleId"] as? String ?? ""
        let fields = msg["fields"] as? [[String: Any]] ?? []
        axQueue.async {
            do { reply(id, data: ["results": try Forms.fill(bundleId, fields)]) } catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "form.submit":
        let bundleId = msg["bundleId"] as? String ?? ""
        let button = msg["button"] as? String ?? ""
        axQueue.async {
            do { try Forms.press(bundleId, button); reply(id, data: ["pressed": true]) } catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "ax.controls":
        // Read-only diagnostics: an app's switch-like controls (mode switches, tabs). Nothing is pressed.
        let bundleId = msg["bundleId"] as? String ?? ""
        axQueue.async {
            guard AXIsProcessTrusted() else { reply(id, ok: false, error: "Accessibility permission is off."); return }
            guard let pair = AX.appElement(bundleId), let window = AX.mainWindow(pair.1) else { reply(id, ok: false, error: "That app isn't open."); return }
            var r = AX.controls(window)
            if r.isEmpty { usleep(900_000); r = AX.controls(window) }
            reply(id, data: r)
        }
    case "ax.modes":
        // Read-only: an app's mode switches (Claude: "Claude" / "Code") and which one is on.
        let bundleId = msg["bundleId"] as? String ?? ""
        axQueue.async {
            guard AXIsProcessTrusted() else { reply(id, ok: false, error: "Accessibility permission is off."); return }
            guard let pair = AX.appElement(bundleId), let window = AX.mainWindow(pair.1) else { reply(id, ok: false, error: "That app isn't open."); return }
            var b = AX.modeButtons(window)
            if b.isEmpty { usleep(900_000); b = AX.modeButtons(window) }
            reply(id, data: ["modes": b.map { $0.label }, "mode": b.first(where: { $0.selected })?.label ?? NSNull()] as [String: Any])
        }
    case "ax.setMode":
        // Switches an app's mode (a radio button or tab with that label) and checks it took. Nothing is typed.
        let bundleId = msg["bundleId"] as? String ?? ""
        let mode = msg["mode"] as? String ?? ""
        axQueue.async {
            do {
                try AX.requireTrust()
                guard !mode.isEmpty else { throw AX.fail(40, "No mode given.") }
                reply(id, data: try AX.setMode(bundleId, mode: mode))
            } catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "ax.top":
        // Read-only diagnostics: an app's windows and the first levels of each (roles and labels).
        let bundleId = msg["bundleId"] as? String ?? ""
        axQueue.async {
            guard let pair = AX.appElement(bundleId) else { reply(id, ok: false, error: "That app isn't open."); return }
            func row(_ el: AXUIElement, _ depth: Int) -> [String] {
                let line = String(repeating: "  ", count: depth) + "\(AX.string(el, kAXRoleAttribute) ?? "?") \(AX.string(el, kAXSubroleAttribute) ?? "") \"\(String((AX.string(el, kAXTitleAttribute) ?? AX.string(el, kAXDescriptionAttribute) ?? "").prefix(50)))\" kids=\(AX.children(el).count)"
                return [line] + (depth < 3 ? AX.children(el).prefix(12).flatMap { row($0, depth + 1) } : [])
            }
            let main = AX.mainWindow(pair.1)
            reply(id, data: ["windows": AX.windows(pair.1).map { w in ["main": main.map { CFEqual($0, w) } ?? false, "tree": row(w, 0)] as [String: Any] }])
        }
    case "ax.refresh":
        // Diagnostics: switches a Chromium app's accessibility tree off and on again (a stuck tree).
        let bundleId = msg["bundleId"] as? String ?? ""
        axQueue.async {
            guard let app = NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).first else { reply(id, ok: false, error: "That app isn't open."); return }
            let el = AXUIElementCreateApplication(app.processIdentifier)
            AXUIElementSetAttributeValue(el, "AXManualAccessibility" as CFString, kCFBooleanFalse)
            usleep(800_000)
            AXUIElementSetAttributeValue(el, "AXManualAccessibility" as CFString, kCFBooleanTrue)
            usleep(1_500_000)
            let roles = AX.windows(el).map { AX.string($0, kAXRoleAttribute) ?? "?" }
            reply(id, data: ["windows": roles])
        }
    case "ax.place":
        // Read-only: whether a place inside an app (Claude Duet) is open, and whether its sidebar entry is on screen.
        let bundleId = msg["bundleId"] as? String ?? ""
        let place = msg["place"] as? String ?? ""
        axQueue.async {
            guard AXIsProcessTrusted() else { reply(id, ok: false, error: "Accessibility permission is off."); return }
            let button = AX.placeButton(bundleId, place)
            reply(id, data: ["open": AX.inPlace(bundleId, place), "button": button.map { AX.buttonLabel($0) } ?? NSNull()] as [String: Any])
        }
    case "ax.openPlace":
        // Opens a place inside an app (as a hand-off would, checked) without typing anything.
        let bundleId = msg["bundleId"] as? String ?? ""
        let place = msg["place"] as? String ?? ""
        axQueue.async {
            do {
                try AX.requireTrust()
                try AX.openPlace(bundleId, view: msg["view"] as? String, place: place)
                reply(id, data: ["open": true])
            } catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "ax.menu":
        // Presses one menu item by its path (["Go", "Back"]). Used to switch an app's view back.
        let bundleId = msg["bundleId"] as? String ?? ""
        let path = msg["path"] as? [String] ?? []
        axQueue.async {
            guard AXIsProcessTrusted() else { reply(id, ok: false, error: "Accessibility permission is off."); return }
            guard let pair = AX.appElement(bundleId) else { reply(id, ok: false, error: "That app isn't open."); return }
            reply(id, data: ["pressed": AX.pressMenu(pair.1, path)])
        }
    case "ax.menuPaths":
        // Read only: every menu command of an app, with its path, enabled state and shortcut.
        let bundleId = msg["bundleId"] as? String ?? ""
        axQueue.async {
            guard AXIsProcessTrusted() else { reply(id, ok: false, error: "Accessibility permission is off."); return }
            guard let pair = AX.menuApp(bundleId) else { reply(id, ok: false, error: "That app isn't open."); return }
            reply(id, data: AX.menuPaths(pair.1))
        }
    case "ax.menuRun":
        // Presses one menu command by its full path, bringing the app forward first (some commands act on the front
        // window only). Never called without the app's own path from ax.menuPaths.
        let bundleId = msg["bundleId"] as? String ?? ""
        let path = msg["path"] as? [String] ?? []
        axQueue.async {
            guard AXIsProcessTrusted() else { reply(id, ok: false, error: "Accessibility permission is off."); return }
            guard let pair = AX.menuApp(bundleId) else { reply(id, ok: false, error: "That app isn't open."); return }
            pair.0.activate()
            Thread.sleep(forTimeInterval: 0.25)
            reply(id, data: ["pressed": AX.pressMenu(pair.1, path)])
        }
    case "ax.menus":
        let bundleId = msg["bundleId"] as? String ?? ""
        axQueue.async {
            guard AXIsProcessTrusted() else { reply(id, ok: false, error: "Accessibility permission is off."); return }
            guard let pair = AX.appElement(bundleId) else { reply(id, ok: false, error: "That app isn't open."); return }
            reply(id, data: AX.menus(pair.1))
        }
    case "ax.send":
        let text = msg["text"] as? String ?? ""
        let image = (msg["image"] as? String).flatMap { Data(base64Encoded: $0) }
        axQueue.async {
            do {
                let r = try AX.sendPrompt(
                    bundleId: msg["bundleId"] as? String,
                    url: msg["url"] as? String,
                    browser: msg["browser"] as? String,
                    newChat: msg["newChat"] as? Bool ?? false,
                    openChat: msg["openChat"] as? String,
                    chatMenu: msg["chatMenu"] as? [String],
                    text: text,
                    image: image,
                    files: msg["files"] as? [String] ?? [],
                    submit: msg["submit"] as? Bool ?? true,
                    returnFocus: msg["returnFocus"] as? Bool ?? true,
                    deadline: msg["deadlineMs"] as? Double,
                    place: (msg["mode"] as? [String: Any]).flatMap { m in (m["place"] as? String).flatMap { $0.isEmpty ? nil : (view: m["view"] as? String, name: $0) } },
                    avoid: msg["avoidPlaces"] as? [String] ?? [])
                var data: [String: Any] = ["bundleId": r.target]
                if let a = r.imageAttached { data["imageAttached"] = a }
                if let n = r.filesAttached { data["filesAttached"] = n }
                reply(id, data: data)
            } catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "duet.read":
        // Claude Duet's app: its message box, the open chat's newest messages, a waiting approval card, the voice call. Read only.
        axQueue.async { reply(id, data: Duet.read()) }
    case "duet.open":
        // Starts it in the background (or brings a closed window back) without taking you out of your app.
        axQueue.async { AX.run("/usr/bin/open", ["-g", "-b", Duet.id]); reply(id) }
    case "duet.send":
        // Your words into its empty box, then its own Send button. Never over words already there.
        let text = msg["text"] as? String ?? ""
        axQueue.async { reply(id, data: Duet.send(text)) }
    case "duet.call":
        let on = msg["on"] as? Bool ?? true
        axQueue.async { reply(id, data: ["pressed": Duet.press(on ? "^Talk with Claude" : "^End (the )?conversation")]) }
    case "duet.mute":
        let on = msg["on"] as? Bool ?? true
        axQueue.async { reply(id, data: ["pressed": Duet.press(on ? "^Mute microphone" : "^Unmute( microphone)?")]) }
    case "duet.press":
        // One button of the approval card with this headline (the user pressed it in the notch).
        let label = msg["label"] as? String ?? "", headline = msg["headline"] as? String ?? "", proof = msg["proof"] as? String ?? ""
        axQueue.async { reply(id, data: ["pressed": Duet.answer(label, headline, proof)]) }
    case "app.hang":
        // Puts an app's own window under the notch (Claude Duet's app): opened if needed, sized, eased up into place, in front.
        let bundleId = msg["bundleId"] as? String ?? ""
        let r = CGRect(x: msg["x"] as? Double ?? 0, y: msg["y"] as? Double ?? 0, width: msg["w"] as? Double ?? 640, height: msg["h"] as? Double ?? 700)
        let still = msg["still"] as? Bool ?? false
        let front = msg["front"] as? Bool ?? true
        axQueue.async {
            do { reply(id, data: try AppHang.hang(bundleId, r, still: still, front: front)) } catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "app.place":
        // Read only: whether that app's window is showing, in front of the others, and where.
        let bundleId = msg["bundleId"] as? String ?? ""
        axQueue.async { reply(id, data: AppHang.place(bundleId)) }
    case "app.tuck":
        // Hides the app (it keeps running, calls and tasks included) and gives its window back the frame it had.
        let bundleId = msg["bundleId"] as? String ?? ""
        let back = (msg["back"] as? [String: Double]).map { CGRect(x: $0["x"] ?? 0, y: $0["y"] ?? 0, width: $0["w"] ?? 0, height: $0["h"] ?? 0) }
        axQueue.async { AppHang.tuck(bundleId, back); reply(id) }
    case "agents.watch":
        // The watch light: which AI apps to keep an eye on (empty = off).
        AgentWatch.set(msg["apps"] as? [String] ?? [])
        reply(id)
    case "agents.windows":
        // Read only, for checking on a real Mac: every on-screen window of the AI apps (layer, size, title).
        reply(id, data: ["windows": AgentWatch.windows(all: true)])
    case "agents.stop":
        // Stops an AI app driving the Mac: its own Stop button, else Escape sent to that app only.
        let bundleId = msg["bundleId"] as? String ?? ""
        axQueue.async {
            do { reply(id, data: try AX.stopAgent(bundleId: bundleId)) } catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "ax.press":
        // Presses one of an agent's own buttons by its exact label (an approval the user picked in Watson).
        let bundleId = msg["bundleId"] as? String ?? ""
        let label = msg["label"] as? String ?? ""
        axQueue.async {
            do {
                guard !label.isEmpty else { throw AX.fail(31, "No button to press.") }
                reply(id, data: try AX.press(bundleId: bundleId, label: label))
            } catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "spotify.searchPlay":
        // Searches Spotify in the background and presses Play on the top result (see AX.spotifySearchPlay).
        let query = msg["query"] as? String ?? ""
        let seconds = msg["seconds"] as? Double ?? 9
        axQueue.async {
            do { reply(id, data: try AX.spotifySearchPlay(query: query, seconds: seconds)) } catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "ax.fileDialog":
        // Types a file the user picked in Watson into the agent's open file dialog.
        let bundleId = msg["bundleId"] as? String ?? ""
        let path = msg["path"] as? String ?? ""
        axQueue.async {
            do { reply(id, data: try AX.fillFileDialog(bundleId: bundleId, path: path)) } catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "ax.copyLast":
        // Presses the Copy button of the newest answer, reads the clipboard, then puts the user's back.
        let bundleId = msg["bundleId"] as? String ?? ""
        axQueue.async {
            do {
                let r = try AX.copyLast(bundleId: bundleId, front: msg["front"] as? Bool ?? true, returnFocus: msg["returnFocus"] as? Bool ?? true, dryRun: msg["dryRun"] as? Bool ?? false)
                reply(id, data: r)
            } catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "ax.chats":
        // Read-only: the chats in an agent's sidebar and the open one. Nothing is clicked.
        let bundleId = msg["bundleId"] as? String ?? ""
        axQueue.async {
            guard AXIsProcessTrusted() else { reply(id, ok: false, error: "Accessibility permission is off."); return }
            guard let pair = AX.appElement(bundleId), let window = AX.mainWindow(pair.1) else { reply(id, ok: false, error: "That app isn't open."); return }
            var r = AX.readChats(window)
            // Chromium apps return an empty tree on the first read after accessibility is switched on.
            if r.chats.isEmpty {
                usleep(900_000)
                r = AX.readChats(window)
            }
            reply(id, data: [
                "current": r.current ?? NSNull(),
                "chats": r.chats.prefix(12).map { ["title": $0.title, "current": $0.current] },
                "mode": r.mode ?? NSNull(),
                "url": AX.contentArea(window).flatMap { AX.url($0) } ?? "",
            ] as [String: Any])
        }
    case "doc.text":
        // Read-only: the whole document behind an app's front window (Preview's PDF, Pages/Word/TextEdit's file), every
        // page, straight from the file (the window only shows a page or two). The file is opened for reading, never changed.
        let bundleId = msg["bundleId"] as? String ?? ""
        let limit = min(max(msg["limit"] as? Int ?? 120_000, 1000), 400_000)
        axQueue.async {
            guard AXIsProcessTrusted() else { reply(id, ok: false, error: "Watson needs Accessibility permission to read your screen."); return }
            guard let pair = AX.appElement(bundleId) else { reply(id, ok: false, error: "That app isn't open."); return }
            let wins = AX.windows(pair.1)
            let doc = wins.lazy.compactMap { AX.string($0, kAXDocumentAttribute as String) }.first { !$0.isEmpty }
            guard let raw = doc, let url = URL(string: raw), url.isFileURL else { reply(id, ok: false, error: "no document"); return }
            var text = ""
            var pages = 0
            let ext = url.pathExtension.lowercased()
            if ext == "pdf", let pdf = PDFDocument(url: url) {
                pages = pdf.pageCount
                var parts: [String] = []
                for i in 0..<pdf.pageCount {
                    if let t = pdf.page(at: i)?.string, !t.isEmpty { parts.append("[Page \(i + 1)]\n" + t) }
                    if parts.reduce(0, { $0 + $1.count }) > limit { break }
                }
                text = parts.joined(separator: "\n\n")
            } else if ["txt", "md", "markdown", "csv", "json", "html", "htm"].contains(ext) {
                text = (try? String(contentsOf: url, encoding: .utf8)) ?? ""
            } else if let a = try? NSAttributedString(url: url, options: [:], documentAttributes: nil) {
                text = a.string
            }
            if text.isEmpty { reply(id, ok: false, error: ext == "pdf" ? "That PDF has no text in it (a scan?)." : "I couldn't read that file."); return }
            reply(id, data: ["path": url.path, "name": url.lastPathComponent, "pages": pages, "text": String(text.prefix(limit)), "cut": text.count > limit])
        }
    case "screen.read":
        // Read-only: the visible text of an app's window (the one whose title matches, if asked).
        let bundleId = msg["bundleId"] as? String ?? ""
        let match = (msg["match"] as? String ?? "").trimmingCharacters(in: .whitespaces)
        // full: the whole page (every assignment on a class page): more time and more lines.
        let full = msg["full"] as? Bool ?? false
        axQueue.async {
            guard AXIsProcessTrusted() else { reply(id, ok: false, error: "Watson needs Accessibility permission to read your screen. Turn it on in System Settings → Privacy & Security → Accessibility."); return }
            guard let pair = AX.appElement(bundleId) else { reply(id, ok: false, error: "That app isn't open."); return }
            usleep(150_000)
            let wins = AX.windows(pair.1)
            let hit = match.isEmpty ? nil : wins.first { w in
                [AX.string(w, kAXTitleAttribute), AX.pageTitle(w)].compactMap { $0 }.contains { $0.range(of: match, options: .caseInsensitive) != nil }
            }
            guard let window = hit ?? AX.mainWindow(pair.1) ?? wins.first else { reply(id, ok: false, error: "That app has no open window."); return }
            func read() -> [String] { AX.snapshot(window, deadline: Date().addingTimeInterval(full ? 9 : 3.5)).lines }
            var lines = read()
            if lines.isEmpty {
                usleep(900_000)
                lines = read()
            }
            let page = AX.contentArea(window).flatMap { AX.url($0) } ?? ""
            reply(id, data: [
                "app": pair.0.localizedName ?? bundleId,
                "title": AX.string(window, kAXTitleAttribute) ?? "",
                "url": page.hasPrefix("http") ? page : "",
                "lines": Array(lines.prefix(full ? 9000 : 3000)),
                "matched": hit != nil,
            ] as [String: Any])
        }
    case "screen.capture":
        // A picture of one app's front window (never Watson's own), downscaled. Needs Screen Recording.
        let bundleId = msg["bundleId"] as? String ?? ""
        let match = (msg["match"] as? String ?? "").trimmingCharacters(in: .whitespaces)
        let maxSide = msg["maxSide"] as? Int ?? 1280
        let quality = msg["quality"] as? Double ?? 0.7
        guard screenRecordingAllowed(id, ask: msg["ask"] as? Bool ?? true) else { return }
        if #available(macOS 14.0, *), msg["display"] as? Bool == true {
            Capture.display(maxSide: maxSide, quality: quality) { result in
                switch result {
                case .success(let data): reply(id, data: data)
                case .failure(let error): reply(id, ok: false, error: error.localizedDescription)
                }
            }
            return
        }
        if #available(macOS 14.0, *), msg["front"] as? Bool == true {
            // The window in front of the user right now (never Watson's own): for a picture taken from the notch while the
            // user's own app keeps the focus, so a remembered app from minutes ago is never what gets pictured.
            Capture.front(maxSide: maxSide, quality: quality) { result in
                switch result {
                case .success(let data): reply(id, data: data)
                case .failure(let error): reply(id, ok: false, error: error.localizedDescription)
                }
            }
            return
        }
        if #available(macOS 14.0, *) {
            Capture.window(bundleId: bundleId, match: match, maxSide: maxSide, quality: quality) { result in
                switch result {
                case .success(let data): reply(id, data: data)
                case .failure(let error): reply(id, ok: false, error: error.localizedDescription)
                }
            }
        } else {
            reply(id, ok: false, error: "Screenshots need macOS 14 or later.")
        }
    case "widgets.list":
        // Read only: the desktop widgets (names are blank without Screen Recording permission).
        reply(id, data: DesktopWidgets.list().map { ["id": Int($0.id), "name": $0.name, "width": Int($0.frame.width), "height": Int($0.frame.height)] as [String: Any] })
    case "ocr.file":
        // The words in an image file (a screenshot the user dropped, or their latest one), read on this Mac by Vision.
        // Read only: the file isn't changed or kept.
        // A photo of an ID (`codes`) is read at most 2,600 px on its long side (a phone photo is 4,000+), with no
        // language correction; it's oriented as the camera saw it.
        let codes = msg["codes"] as? Bool ?? false
        let thumbOpts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: 2600, kCGImageSourceCreateThumbnailWithTransform: true]
        guard let p = msg["path"] as? String,
              let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: p) as CFURL, nil),
              let img = codes ? CGImageSourceCreateThumbnailAtIndex(src, 0, thumbOpts as CFDictionary) : CGImageSourceCreateImageAtIndex(src, 0, nil) else {
            reply(id, ok: false, error: "That image couldn’t be opened.")
            return
        }
        DispatchQueue.global(qos: .userInitiated).async {
            let text = TextReader.lines(img, accurate: true, codes: codes).joined(separator: "\n")
            DispatchQueue.main.async { reply(id, data: ["text": text]) }
        }
    case "pdf.text":
        // The words in a PDF file (a W-2, a scanned passport): its text layer, and for pages with none (a scan) the
        // page drawn as a picture and read by Vision, on this Mac. Read only: the file isn't changed or kept.
        guard let p = msg["path"] as? String, let pdf = PDFDocument(url: URL(fileURLWithPath: p)) else {
            reply(id, ok: false, error: "That PDF couldn’t be opened.")
            return
        }
        // ID documents (`codes`): at most 4 pages, each drawn no bigger than 2,200 px on its long side (a phone scan's page
        // can be thousands of points: drawn at 2.5× it was a 7,000 px image that took minutes), read without language correction.
        let codes = msg["codes"] as? Bool ?? false
        let maxPages = codes ? 4 : 12
        DispatchQueue.global(qos: .userInitiated).async {
            var parts: [String] = []
            for i in 0..<min(pdf.pageCount, maxPages) {
                guard let page = pdf.page(at: i) else { continue }
                let t = page.string ?? ""
                if t.trimmingCharacters(in: .whitespacesAndNewlines).count > 20 { parts.append(t); continue }
                let box = page.bounds(for: .mediaBox)
                let longSide = max(box.width, box.height, 1)
                let scale = min(2.5, 2200 / longSide)
                // Drawn straight into a bitmap with Core Graphics (PDFKit's thumbnail took ~30 s for one scanned page).
                let w = Int(box.width * scale), h = Int(box.height * scale)
                guard let ref = page.pageRef, w > 0, h > 0,
                      let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { continue }
                ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
                ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
                ctx.scaleBy(x: scale, y: scale)
                ctx.translateBy(x: -box.minX, y: -box.minY)
                ctx.drawPDFPage(ref)
                if let cg = ctx.makeImage() { parts.append(TextReader.lines(cg, accurate: true, codes: codes).joined(separator: "\n")) }
            }
            let text = parts.joined(separator: "\n\n")
            DispatchQueue.main.async { reply(id, data: ["text": text]) }
        }
    case "widgets.capture":
        // One numbered picture of the desktop widgets (all, or the given ids). Needs Screen Recording.
        let ids = (msg["ids"] as? [Any])?.compactMap { ($0 as? NSNumber)?.uint32Value }
        guard screenRecordingAllowed(id) else { return }
        if #available(macOS 14.0, *) {
            DesktopWidgets.composite(ids: ids?.isEmpty == false ? ids : nil, maxSide: msg["maxSide"] as? Int ?? 1280, quality: msg["quality"] as? Double ?? 0.75) { result in
                switch result {
                case .success(let data): reply(id, data: data)
                case .failure(let error): reply(id, ok: false, error: error.localizedDescription)
                }
            }
        } else {
            reply(id, ok: false, error: "Reading desktop widgets needs macOS 14 or later.")
        }
    case "widgets.images":
        // Each desktop widget (all, or the given ids) as its own picture: the dashboard's live mirrors
        // and reading one widget. Without Screen Recording it lists them without pictures and never
        // asks (the dashboard shows a button for it instead of a prompt every refresh). Read only.
        let ids = (msg["ids"] as? [Any])?.compactMap { ($0 as? NSNumber)?.uint32Value }
        let items = DesktopWidgets.list().filter { ids == nil || ids!.isEmpty || ids!.contains($0.id) }
        let meta = items.map { ["id": Int($0.id), "name": $0.name, "width": Int($0.frame.width), "height": Int($0.frame.height)] as [String: Any] }
        guard CGPreflightScreenCaptureAccess() else { return reply(id, data: ["allowed": false, "widgets": meta] as [String: Any]) }
        if #available(macOS 14.0, *) {
            DesktopWidgets.images(items, scale: CGFloat(msg["scale"] as? Double ?? 2), maxSide: msg["maxSide"] as? Int ?? 800, quality: msg["quality"] as? Double ?? 0.8, png: msg["format"] as? String == "png") { rows in
                reply(id, data: ["allowed": true, "widgets": rows] as [String: Any])
            }
        } else {
            reply(id, data: ["allowed": true, "widgets": meta] as [String: Any])
        }
    case "ax.insert":
        let bundleId = msg["bundleId"] as? String ?? ""
        let text = msg["text"] as? String ?? ""
        axQueue.async {
            do { try AX.insert(bundleId: bundleId, text: text); reply(id) }
            catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "calendar.events":
        Apple.access(.event) { granted in
            guard granted else { reply(id, ok: false, error: "Watson doesn't have access to Calendar. Allow it in System Settings → Privacy & Security → Calendars."); return }
            let from = date(msg["from"]) ?? Calendar.current.startOfDay(for: Date())
            let to = date(msg["to"]) ?? from.addingTimeInterval(86_400)
            reply(id, data: Apple.events(from: from, to: to))
        }
    case "calendar.add":
        Apple.access(.event) { granted in
            guard granted else { reply(id, ok: false, error: "Watson doesn't have access to Calendar."); return }
            guard let start = date(msg["start"]) else { reply(id, ok: false, error: "Missing start time."); return }
            let end = date(msg["end"]) ?? start.addingTimeInterval(3600)
            do {
                reply(id, data: try Apple.addEvent(title: msg["title"] as? String ?? "New event", start: start, end: end, allDay: msg["allDay"] as? Bool ?? false, location: msg["location"] as? String, notes: msg["notes"] as? String, calendar: msg["calendar"] as? String))
            } catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "calendar.update":
        Apple.access(.event) { granted in
            guard granted else { reply(id, ok: false, error: "Watson doesn't have access to Calendar."); return }
            do { reply(id, data: try Apple.updateEvent(msg)) } catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "calendar.delete":
        Apple.access(.event) { granted in
            guard granted else { reply(id, ok: false, error: "Watson doesn't have access to Calendar."); return }
            do { reply(id, data: try Apple.deleteEvent(msg)) } catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "calendar.list":
        Apple.access(.event) { granted in
            guard granted else { reply(id, ok: false, error: "Watson doesn't have access to Calendar."); return }
            reply(id, data: Apple.calendarList())
        }
    case "calendar.get":
        Apple.access(.event) { granted in
            guard granted else { reply(id, ok: false, error: "Watson doesn't have access to Calendar."); return }
            reply(id, data: Apple.event(id: msg["eventId"] as? String ?? "") ?? NSNull())
        }
    case "ax.edit":
        let bundleId = msg["bundleId"] as? String ?? ""
        let text = msg["text"] as? String ?? ""
        let count = msg["deleteCount"] as? Int ?? 0
        axQueue.async {
            do { reply(id, data: ["field": try AX.edit(bundleId: bundleId, deleteCount: count, text: text)]) }
            catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "audio.mute":
        // Dictation started: the Mac's own sound is silenced (after Watson's start sound).
        SystemMute.shared.engage(after: msg["delay"] as? Double ?? 0.15)
        reply(id)
    case "audio.unmute":
        SystemMute.shared.release(after: msg["delay"] as? Double ?? 0.25)
        reply(id)
    case "ax.wake":
        // Dictation into a browser is starting: wake its pages' accessibility (once per launch).
        let bundleId = msg["bundleId"] as? String ?? ""
        axQueue.async { AX.wakeAccessibility(bundleId); reply(id) }
    case "keys.watch":
        HoldKey.want(msg["key"] as? String ?? "")
        reply(id)
    case "combo.watch":
        ComboKey.want(msg["on"] as? Bool ?? false)
        reply(id)
    case "keys.unwatch":
        HoldKey.want("")
        reply(id)
    case "calendar.remove":
        Apple.access(.event) { granted in
            guard granted else { reply(id, ok: false, error: "Watson doesn't have access to Calendar."); return }
            reply(id, data: ["removed": Apple.removeEvents(ids: msg["ids"] as? [String] ?? [])])
        }
    case "reminders.list":
        Apple.access(.reminder) { granted in
            guard granted else { reply(id, ok: false, error: "Watson doesn't have access to Reminders. Allow it in System Settings → Privacy & Security → Reminders."); return }
            Apple.reminders(list: msg["list"] as? String, limit: msg["limit"] as? Int ?? 40) { reply(id, data: $0) }
        }
    case "reminders.add":
        Apple.access(.reminder) { granted in
            guard granted else { reply(id, ok: false, error: "Watson doesn't have access to Reminders."); return }
            do { reply(id, data: try Apple.addReminder(title: msg["title"] as? String ?? "", due: date(msg["due"]), list: msg["list"] as? String, listId: msg["listId"] as? String, notes: msg["notes"] as? String)) }
            catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "echo.test":
        let t = EchoTest(); echoTest = t
        t.run(vp: msg["vp"] as? Bool ?? true) { reply(id, data: $0); echoTest = nil }
    case "audio.probe":
        reply(id, data: audioProbe(only: msg["only"] as? Int))
    case "reminders.setDue":
        Apple.access(.reminder) { granted in
            guard granted else { reply(id, ok: false, error: "Watson doesn't have access to Reminders."); return }
            do { reply(id, data: try Apple.setReminderDue(id: msg["reminderId"] as? String ?? "", due: date(msg["due"]))) }
            catch { reply(id, ok: false, error: error.localizedDescription) }
        }
    case "reminders.complete":
        Apple.access(.reminder) { granted in
            guard granted else { reply(id, ok: false, error: "Watson doesn't have access to Reminders."); return }
            Apple.completeReminder(msg["title"] as? String ?? "", id: msg["reminderId"] as? String) { result in
                switch result {
                case .success(let data): reply(id, data: data)
                case .failure(let error): reply(id, ok: false, error: error.localizedDescription)
                }
            }
        }
    case "record.start":
        guard #available(macOS 26.0, *) else { reply(id, ok: false, error: "Recording and transcribing needs macOS 26 or later."); return }
        let rec = (recorderBox as? Recorder) ?? Recorder()
        recorderBox = rec
        let useMic = msg["mic"] as? Bool ?? true
        let system = msg["system"] as? Bool ?? false
        let lang = (msg["locale"] as? String) ?? voice.locale
        Task {
            do {
                try await rec.start(mic: useMic, system: system, locale: lang, audio: msg["audio"] as? String)
                log("record: started (mic \(useMic), call sound \(system))")
                reply(id, data: ["started": true])
            } catch {
                _ = await rec.stop()
                log("record: couldn't start: \(error.localizedDescription)")
                reply(id, ok: false, error: error.localizedDescription)
            }
        }
    case "record.stop":
        guard #available(macOS 26.0, *), let rec = recorderBox as? Recorder else { reply(id, data: ["seconds": 0, "words": 0]); return }
        Task {
            let r = await rec.stop()
            log("record: stopped")
            reply(id, data: r)
        }
    case "menubar.watch":
        MenuBarWatch.enabled = msg["on"] as? Bool ?? false
        MenuBarWatch.peek = msg["peek"] as? Bool ?? false
        if !MenuBarWatch.enabled && MenuBarWatch.shown {
            MenuBarWatch.shown = false
        }
        reply(id, data: ["on": MenuBarWatch.enabled])
    case "ax.selection":
        // Read-only: the text selected in an app's focused field or document ("make this more professional").
        let bundleId = msg["bundleId"] as? String ?? ""
        axQueue.async {
            guard AXIsProcessTrusted(), let pair = AX.appElement(bundleId) else { reply(id, ok: false, error: "That app isn't open."); return }
            AXUIElementSetMessagingTimeout(pair.1, 1.0)
            var focused: CFTypeRef?
            guard AXUIElementCopyAttributeValue(pair.1, kAXFocusedUIElementAttribute as CFString, &focused) == .success, let f = focused else { reply(id, data: ["text": ""]); return }
            let el = f as! AXUIElement
            let sel = AX.string(el, kAXSelectedTextAttribute as String) ?? ""
            reply(id, data: ["text": String(sel.prefix(20_000))])
        }
    case "ax.caret":
        // Where the text cursor is in the focused app (screen points, top-left origin), read only:
        // the selection's bounds, else the focused field's lower-left corner.
        // Polled every 160 ms on the main thread while dictating into an app: a frozen app gets a quarter second,
        // never the default six, so listening and speaking commands are never held up behind it.
        // (Asked of the front app's own element: a timeout set on the system-wide element would apply to every call.)
        guard let front = NSWorkspace.shared.frontmostApplication else { reply(id, data: ["found": false]); return }
        let frontEl = AXUIElementCreateApplication(front.processIdentifier)
        AXUIElementSetMessagingTimeout(frontEl, 0.25)
        var focused: CFTypeRef?
        guard AXUIElementCopyAttributeValue(frontEl, kAXFocusedUIElementAttribute as CFString, &focused) == .success, let el = focused, CFGetTypeID(el) == AXUIElementGetTypeID() else {
            reply(id, data: ["found": false]); return
        }
        let field = el as! AXUIElement
        AXUIElementSetMessagingTimeout(field, 0.25)
        var rangeRef: CFTypeRef?
        var rect = CGRect.null
        if AXUIElementCopyAttributeValue(field, kAXSelectedTextRangeAttribute as CFString, &rangeRef) == .success, let range = rangeRef {
            var boundsRef: CFTypeRef?
            if AXUIElementCopyParameterizedAttributeValue(field, kAXBoundsForRangeParameterizedAttribute as CFString, range, &boundsRef) == .success, let b = boundsRef, CFGetTypeID(b) == AXValueGetTypeID() {
                var r = CGRect.zero
                if AXValueGetValue(b as! AXValue, .cgRect, &r), r.height > 0, r.origin.x > -10_000 { rect = r }
            }
        }
        if rect.isNull {
            var posRef: CFTypeRef?
            var sizeRef: CFTypeRef?
            var pos = CGPoint.zero
            var size = CGSize.zero
            if AXUIElementCopyAttributeValue(field, kAXPositionAttribute as CFString, &posRef) == .success, let pv = posRef, CFGetTypeID(pv) == AXValueGetTypeID(), AXValueGetValue(pv as! AXValue, .cgPoint, &pos),
               AXUIElementCopyAttributeValue(field, kAXSizeAttribute as CFString, &sizeRef) == .success, let sv = sizeRef, CFGetTypeID(sv) == AXValueGetTypeID(), AXValueGetValue(sv as! AXValue, .cgSize, &size) {
                rect = CGRect(x: pos.x + 8, y: pos.y + max(0, size.height - 24), width: 2, height: min(20, size.height))
            }
        }
        guard !rect.isNull else { reply(id, data: ["found": false]); return }
        reply(id, data: ["found": true, "x": rect.origin.x, "y": rect.origin.y, "w": max(2, rect.width), "h": max(12, rect.height)])
    case "screen.notch":
        // The camera housing's height per screen (0 = no notch), from the screen's safe area.
        var out: [[String: Any]] = []
        for sc in NSScreen.screens {
            let num = (sc.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value ?? 0
            var top: CGFloat = 0
            var width: CGFloat = 0
            if #available(macOS 12.0, *) {
                top = sc.safeAreaInsets.top
                // The housing's width: what's left between the usable areas on either side of it.
                if top > 0, let l = sc.auxiliaryTopLeftArea, let r = sc.auxiliaryTopRightArea { width = max(0, sc.frame.width - l.width - r.width) }
            }
            out.append(["id": num, "top": top, "width": width])
        }
        reply(id, data: ["screens": out])
    case "ping":
        reply(id, data: ["pong": true])
    default:
        reply(id, ok: false, error: "Unknown command \(cmd)")
    }
}

// MARK: - Headphones connecting (for a short animation in the island)

/// Watches the Mac's audio devices; a Bluetooth output that wasn't there before (AirPods, Beats, other
/// headphones) is announced once as `{ev:"accessory", name, kind}`. Names only; nothing else is read.
enum AccessoryWatch {
    static var known = Set<AudioObjectID>()

    static func outputs() -> [(AudioObjectID, String, UInt32)] {
        var addr = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDevices, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var size: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &size) == noErr else { return [] }
        var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
        guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &size, &ids) == noErr else { return [] }
        return ids.compactMap { id in
            var streams = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyStreams, mScope: kAudioDevicePropertyScopeOutput, mElement: kAudioObjectPropertyElementMain)
            var n: UInt32 = 0
            guard AudioObjectGetPropertyDataSize(id, &streams, 0, nil, &n) == noErr, n > 0 else { return nil }
            var nameAddr = AudioObjectPropertyAddress(mSelector: kAudioObjectPropertyName, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
            var name: Unmanaged<CFString>?
            var nsz = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
            guard AudioObjectGetPropertyData(id, &nameAddr, 0, nil, &nsz, &name) == noErr, let nm = name?.takeRetainedValue() as String? else { return nil }
            var tAddr = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyTransportType, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
            var transport: UInt32 = 0
            var tsz = UInt32(MemoryLayout<UInt32>.size)
            _ = AudioObjectGetPropertyData(id, &tAddr, 0, nil, &tsz, &transport)
            return (id, nm, transport)
        }
    }

    static func kind(_ name: String) -> String {
        let n = name.lowercased()
        if n.contains("airpods max") { return "airpods-max" }
        if n.contains("airpods pro") { return "airpods-pro" }
        if n.contains("airpods") { return "airpods" }
        if n.contains("beats") { return "beats" }
        return "headphones"
    }

    /// The Mac's own microphone, when the default mic is a Bluetooth one (AirPods). Opening a Bluetooth mic puts the
    /// headphones in phone-call mode: music drops to call quality and a press on the stem mutes the mic instead of
    /// pausing or skipping the song. So Watson listens through the built-in mic then. nil = use the default.
    static func builtInMicInstead() -> AudioObjectID? {
        func transport(_ id: AudioObjectID) -> UInt32 {
            var a = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyTransportType, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
            var t: UInt32 = 0
            var sz = UInt32(MemoryLayout<UInt32>.size)
            _ = AudioObjectGetPropertyData(id, &a, 0, nil, &sz, &t)
            return t
        }
        var dAddr = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultInputDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var def = AudioObjectID(0)
        var dsz = UInt32(MemoryLayout<AudioObjectID>.size)
        guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &dAddr, 0, nil, &dsz, &def) == noErr, def != 0 else { return nil }
        let t = transport(def)
        guard t == kAudioDeviceTransportTypeBluetooth || t == kAudioDeviceTransportTypeBluetoothLE else { return nil }
        var addr = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDevices, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var size: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &size) == noErr else { return nil }
        var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
        guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &size, &ids) == noErr else { return nil }
        return ids.first { id in
            var streams = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyStreams, mScope: kAudioDevicePropertyScopeInput, mElement: kAudioObjectPropertyElementMain)
            var n: UInt32 = 0
            return transport(id) == kAudioDeviceTransportTypeBuiltIn && AudioObjectGetPropertyDataSize(id, &streams, 0, nil, &n) == noErr && n > 0
        }
    }

    /// Is Watson's voice going to headphones (Bluetooth, AirPods, USB headset, or the headphone jack)? Then the mic
    /// can't hear Watson, so talking over it works even without echo cancellation.
    static func headphonesOut() -> Bool {
        var addr = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultOutputDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var device = AudioObjectID(0)
        var size = UInt32(MemoryLayout<AudioObjectID>.size)
        guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &size, &device) == noErr, device != 0 else { return false }
        var tAddr = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyTransportType, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var transport: UInt32 = 0
        var tsz = UInt32(MemoryLayout<UInt32>.size)
        _ = AudioObjectGetPropertyData(device, &tAddr, 0, nil, &tsz, &transport)
        // Bluetooth or USB counts only when it is something worn (a speaker, a display or a car would let the mic hear Watson).
        var nameAddr = AudioObjectPropertyAddress(mSelector: kAudioObjectPropertyName, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var name: Unmanaged<CFString>?
        var nsz = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
        let deviceName = (AudioObjectGetPropertyData(device, &nameAddr, 0, nil, &nsz, &name) == noErr ? (name?.takeRetainedValue() as String?) : nil)?.lowercased() ?? ""
        let worn = ["airpods", "headphone", "headset", "earbud", "buds", "beats", "earphone", "in-ear", "wh-1000", "wf-1000", "quietcomfort", "jabra", "pods"].contains { deviceName.contains($0) }
        if (transport == kAudioDeviceTransportTypeBluetooth || transport == kAudioDeviceTransportTypeBluetoothLE || transport == kAudioDeviceTransportTypeUSB) && worn { return true }
        // The built-in output with something in the headphone jack reports the data source 'hdpn'.
        var dsAddr = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyDataSource, mScope: kAudioDevicePropertyScopeOutput, mElement: kAudioObjectPropertyElementMain)
        var source: UInt32 = 0
        var dsz = UInt32(MemoryLayout<UInt32>.size)
        if AudioObjectGetPropertyData(device, &dsAddr, 0, nil, &dsz, &source) == noErr, source == 0x6864_706E { return true } // 'hdpn'
        return false
    }

    static var headphonesReported: Bool?
    static var silentReported: Bool?
    static var watched = Set<AudioObjectID>()

    /// The user's own sound is off: the output in use is muted or its volume is at zero. Watson's own dictation
    /// mute doesn't count (the last value stands while it's on).
    static func outputSilent() -> Bool {
        guard let device = SystemMute.systemDevice(kAudioHardwarePropertyDefaultOutputDevice) else { return false }
        if SystemMute.isMuted(device) { return true }
        let volumes = SystemMute.volumeElements(device).compactMap { SystemMute.volume(device, $0) }
        return !volumes.isEmpty && volumes.allSatisfy { $0 <= 0.001 }
    }

    /// Follows the mute switch and the volume of the output in use (registered once per device).
    static func watchVolume() {
        guard let device = SystemMute.systemDevice(kAudioHardwarePropertyDefaultOutputDevice), !watched.contains(device) else { return }
        watched.insert(device)
        for selector in [kAudioDevicePropertyMute, kAudioDevicePropertyVolumeScalar] {
            for element in [kAudioObjectPropertyElementMain, 1, 2] as [UInt32] {
                var addr = AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeOutput, mElement: element)
                if AudioObjectHasProperty(device, &addr) {
                    AudioObjectAddPropertyListenerBlock(device, &addr, DispatchQueue.main) { _, _ in reportOutput() }
                }
            }
        }
    }

    static func reportOutput() {
        watchVolume()
        let on = headphonesOut()
        let silent = SystemMute.shared.engaged ? (silentReported ?? false) : outputSilent()
        if headphonesReported == on && silentReported == silent { return }
        headphonesReported = on
        silentReported = silent
        emit(["ev": "output", "headphones": on, "silent": silent])
    }

    static func start() {
        reportOutput()
        var outAddr = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultOutputDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        AudioObjectAddPropertyListenerBlock(AudioObjectID(kAudioObjectSystemObject), &outAddr, DispatchQueue.main) { _, _ in reportOutput() }
        known = Set(outputs().map { $0.0 })
        var addr = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDevices, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        AudioObjectAddPropertyListenerBlock(AudioObjectID(kAudioObjectSystemObject), &addr, DispatchQueue.main) { _, _ in
            let now = outputs()
            for (id, name, transport) in now where !known.contains(id) {
                let bt = transport == kAudioDeviceTransportTypeBluetooth || transport == kAudioDeviceTransportTypeBluetoothLE
                if bt || name.lowercased().contains("airpods") {
                    emit(["ev": "accessory", "name": name, "kind": kind(name)])
                }
            }
            known = Set(now.map { $0.0 })
        }
    }
}

AccessoryWatch.start()

// MARK: - The menu bar sliding down in full-screen apps (the notch style rides with it)

/// In a full-screen app macOS reveals the menu bar when the pointer rests at the top edge. While Watson
/// is a notch, that moment is reported (`{ev:"menubar", shown, height}`) so the notch slides down with
/// the bar and back up after. Only the pointer's height is looked at; nothing is read from any app
/// except whether its window is full screen.
enum MenuBarWatch {
    static var enabled = false
    /// Watson is hidden: the pointer resting at the top edge is reported (`{ev:"topedge"}`) so it can peek.
    static var peek = false
    static var lastPoke = Date.distantPast
    static var shown = false
    static var atTop: Date?
    static var lastBar: CGFloat = 0

    static func barHeight(_ sc: NSScreen) -> CGFloat {
        let h = sc.frame.maxY - sc.visibleFrame.maxY
        if h > 10 { lastBar = h }
        return lastBar > 10 ? lastBar : 30
    }

    static func frontFullScreen() -> Bool {
        guard let app = NSWorkspace.shared.frontmostApplication else { return false }
        let ax = AXUIElementCreateApplication(app.processIdentifier)
        var win: CFTypeRef?
        guard AXUIElementCopyAttributeValue(ax, kAXFocusedWindowAttribute as CFString, &win) == .success, let w = win else { return false }
        var fs: CFTypeRef?
        guard AXUIElementCopyAttributeValue(w as! AXUIElement, "AXFullScreen" as CFString, &fs) == .success else { return false }
        return (fs as? Bool) ?? false
    }

    /// The pointer, checked on a light timer (the helper has no app event loop, so global event monitors
    /// never fire here): ~8 times a second, faster while it's at the top edge.
    static func tick(_ p: NSPoint) {
        guard enabled || peek else { atTop = nil; return }
        guard let sc = NSScreen.screens.first(where: { NSMouseInRect(p, $0.frame, false) }) else { return }
        let fromTop = sc.frame.maxY - p.y
        if peek && fromTop <= 2 && Date().timeIntervalSince(lastPoke) > 0.15 {
            lastPoke = Date()
            emit(["ev": "topedge"])
        }
        guard enabled else { return }
        if !shown {
            if fromTop <= 1.5 {
                if atTop == nil { atTop = Date() }
                // macOS waits a beat before the bar comes down; so does the notch.
                if let t = atTop, Date().timeIntervalSince(t) >= 0.28 {
                    atTop = nil
                    if frontFullScreen() {
                        shown = true
                        emit(["ev": "menubar", "shown": true, "height": Double(barHeight(sc))])
                    }
                }
            } else {
                atTop = nil
            }
        } else {
            // macOS keeps the bar down while the pointer is in it, while one of its menus is open, and a
            // moment after the pointer leaves: the notch goes up only when the bar does.
            // Never held down for long by a menu: 6 s away from the bar and it goes up regardless.
            let away = outSince.map { Date().timeIntervalSince($0) } ?? 0
            if fromTop <= barHeight(sc) + 8 || (away < 6 && (NSEvent.pressedMouseButtons & 1 == 1 || menuOpen())) {
                if fromTop <= barHeight(sc) + 8 { outSince = nil } else if outSince == nil { outSince = Date() }
                return
            }
            if outSince == nil { outSince = Date() }
            if let t = outSince, Date().timeIntervalSince(t) >= 0.3 {
                shown = false
                outSince = nil
                emit(["ev": "menubar", "shown": false, "height": Double(barHeight(sc))])
            }
        }
    }

    static var outSince: Date?

    /// A menu dropped down from the menu bar is open: a window at the pop-up menu level whose top sits right
    /// under the bar (other apps keep windows at that level elsewhere all the time; those don't count).
    static func menuOpen() -> Bool {
        let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
        let menuLevel = Int(CGWindowLevelForKey(.popUpMenuWindow))
        let bar = lastBar > 10 ? lastBar : 30
        return list.contains { w in
            guard (w[kCGWindowLayer as String] as? Int) == menuLevel, let b = w[kCGWindowBounds as String] as? [String: Any] else { return false }
            let y = (b["Y"] as? Double) ?? Double((b["Y"] as? Int) ?? -1)
            let h = (b["Height"] as? Double) ?? Double((b["Height"] as? Int) ?? 0)
            return y >= bar - 4 && y <= bar + 6 && h > 20
        }
    }
}

for sc in NSScreen.screens { _ = MenuBarWatch.barHeight(sc) }

// MARK: - Files being dragged (so the pill can catch a drop)

/// The pill's window lets clicks through to what's behind it, which also lets drags through. When a drag
/// of files starts anywhere, Watson is told (`{ev:"drag", state:"start"}`) so it can open the pill to drops
/// while the pointer is near it, and told again when the button is let go. Only the drag's having files
/// is looked at, not which files.
enum DragWatch {
    static var lastChange = NSPasteboard(name: .drag).changeCount
    static var active = false

    /// With the button held, a new drag pasteboard holding files (or a promised file, or an image) = something to drop.
    /// The drag's contents can arrive a moment after it starts (a screenshot's floating thumbnail especially), so while the
    /// button stays down it keeps looking; the count it compares with is only taken while the button is up. (Taking it at
    /// the first look once lost every drag whose contents weren't there yet: the drop zone never opened.)
    static func tick() {
        let down = NSEvent.pressedMouseButtons & 1 == 1
        if !down {
            lastChange = NSPasteboard(name: .drag).changeCount
        }
        if down && !active {
            let pb = NSPasteboard(name: .drag)
            guard pb.changeCount != lastChange else { return }
            // Files from Finder, and also a screenshot dragged straight from its floating thumbnail (a file promise, not
            // saved yet) or an image dragged out of an app: those once never woke the drop zone, so the drop was lost.
            let types = pb.types ?? []
            let promised = types.contains(NSPasteboard.PasteboardType("com.apple.NSFilePromiseItemMetaData")) || types.contains(NSPasteboard.PasteboardType("com.apple.pasteboard.promised-file-url")) || types.contains(NSPasteboard.PasteboardType(kPasteboardTypeFileURLPromise as String))
            let image = types.contains(.png) || types.contains(.tiff)
            guard pb.canReadObject(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) || promised || image else { return }
            active = true
            lastChange = pb.changeCount
            log("A drag started (\(promised ? "promised file" : image ? "image" : "file"))")
            emit(["ev": "drag", "state": "start"])
        } else if !down && active {
            active = false
            emit(["ev": "drag", "state": "end"])
        }
    }
}

/// Something new was copied (by the user): what kind and how big, never what. Watson's own copy and paste
/// (hand-offs, reading an answer through its Copy button) is ignored: anything within 20 s of an `ax.` command.
enum ClipboardWatch {
    static var last = NSPasteboard.general.changeCount
    static var axAt = Date.distantPast

    static func tick() {
        let pb = NSPasteboard.general
        let n = pb.changeCount
        guard n != last else { return }
        last = n
        guard Date().timeIntervalSince(axAt) > 20 else { return }
        let types = pb.types ?? []
        // Watson's own clipboard writes carry both markers (AX.paste): never the user's copy.
        if types.contains(AX.transientType) && types.contains(AX.autoGeneratedType) { return }
        if types.contains(.fileURL) {
            let count = (pb.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) ?? []).count
            emit(["ev": "clipboard", "kind": "file", "size": count])
        } else if types.contains(.png) || types.contains(.tiff) {
            emit(["ev": "clipboard", "kind": "image", "size": 0])
        } else if types.contains(.string) {
            // Password managers and apps' own transient copies mark them (nspasteboard.org): those are never kept in
            // Watson's clipboard history, and nothing of them is read, not even their length. Otherwise only the kind,
            // size and source app are sent, never the text.
            let marks: Set<String> = ["org.nspasteboard.ConcealedType", "org.nspasteboard.TransientType", "org.nspasteboard.AutoGeneratedType", "com.agilebits.onepassword"]
            let hidden = types.contains { marks.contains($0.rawValue) }
            let size = hidden ? 0 : (pb.string(forType: .string)?.utf16.count ?? 0) // utf16: the length without walking the text
            var ev: [String: Any] = ["ev": "clipboard", "kind": "text", "size": size, "private": hidden]
            if let app = NSWorkspace.shared.frontmostApplication?.localizedName { ev["app"] = app }
            emit(ev)
        }
    }
}

/// New notification banners, read through Accessibility on Notification Center's own windows (no notification database
/// is read, the banners are left as they are). Each new banner becomes {ev:"notification", key, desc, texts:[{id, text}]};
/// the app parses who it's from. Only while turned on (notifications.watch) and Accessibility is allowed.
enum NotificationWatch {
    static var observer: AXObserver?
    static var pid: pid_t = 0
    static var on = false
    static var seen: [String] = []
    static var ticks = 0
    /// One scan waiting at a time: a single banner fires many AX notifications.
    static var scanQueued = false
    /// Banners by key, so "open it" can press the real one while it's still on screen.
    static var banners: [String: AXUIElement] = [:]

    static func start() {
        on = true
        attach()
    }

    static func stop() {
        on = false
        if let o = observer { CFRunLoopRemoveSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(o), .defaultMode) }
        observer = nil
        pid = 0
        banners = [:]
    }

    /// (Re)attaches to Notification Center's process; called on start and on the light timer (it restarts sometimes).
    static func attach() {
        guard on, AXIsProcessTrusted() else { return }
        guard let nc = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.notificationcenterui").first else { return }
        if nc.processIdentifier == pid, observer != nil { return }
        if let o = observer { CFRunLoopRemoveSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(o), .defaultMode) }
        observer = nil
        pid = nc.processIdentifier
        var obs: AXObserver?
        let callback: AXObserverCallback = { _, _, _, _ in
            if NotificationWatch.scanQueued { return }
            NotificationWatch.scanQueued = true
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                NotificationWatch.scanQueued = false
                NotificationWatch.scan()
            }
        }
        guard AXObserverCreate(pid, callback, &obs) == .success, let o = obs else { pid = 0; return }
        let app = AXUIElementCreateApplication(pid)
        // A busy Notification Center (it also hosts the desktop widgets) never holds the helper for long.
        AXUIElementSetMessagingTimeout(app, 0.5)
        var added = 0
        for n in [kAXWindowCreatedNotification, kAXLayoutChangedNotification, kAXCreatedNotification] {
            if AXObserverAddNotification(o, app, n as CFString, nil) == .success { added += 1 }
        }
        // Nothing registered (Notification Center still starting at login): try again on a later tick.
        guard added > 0 else { pid = 0; return }
        CFRunLoopAddSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(o), .defaultMode)
        observer = o
    }

    static func scan() {
        guard on, pid != 0 else { return }
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 0.5)
        var found: [AXUIElement] = []
        func walk(_ el: AXUIElement, _ depth: Int) {
            if depth > 7 || found.count > 12 { return }
            let sub = AX.string(el, kAXSubroleAttribute) ?? ""
            if sub == "AXNotificationCenterBanner" || sub == "AXNotificationCenterAlert" { found.append(el); return }
            for kid in AX.children(el) { walk(kid, depth + 1) }
        }
        for w in AX.windows(app) { walk(w, 0) }
        for b in found {
            var texts: [[String: String]] = []
            func collect(_ el: AXUIElement, _ depth: Int) {
                if depth > 5 || texts.count > 8 { return }
                if AX.string(el, kAXRoleAttribute) == "AXStaticText", let v = AX.string(el, kAXValueAttribute), !v.isEmpty {
                    texts.append(["id": AX.string(el, kAXIdentifierAttribute) ?? "", "text": String(v.prefix(500))])
                }
                for kid in AX.children(el) { collect(kid, depth + 1) }
            }
            collect(b, 0)
            let desc = String((AX.string(b, kAXDescriptionAttribute) ?? "").prefix(600))
            if texts.isEmpty && desc.isEmpty { continue }
            let key = String((desc + texts.map { $0["text"] ?? "" }.joined(separator: "|")).hashValue)
            banners[key] = b
            if seen.contains(key) { continue }
            seen.append(key)
            if seen.count > 60 { seen.removeFirst(seen.count - 60) }
            emit(["ev": "notification", "key": key, "desc": desc, "texts": texts])
        }
        if banners.count > 40 { banners = banners.filter { k, _ in seen.suffix(20).contains(k) } }
    }

    /// Presses a banner that's still on screen (it opens what it's about). False when it's gone.
    static func open(_ key: String) -> Bool {
        guard let b = banners[key] else { return false }
        return AXUIElementPerformAction(b, kAXPressAction as CFString) == .success
    }
}

/// What Spotify or Music is playing, from the apps' own broadcasts (no polling, nothing launched): each change
/// of track or state becomes `{ev:"nowPlaying", app, state, title, artist}`; an app quitting says "stopped".
enum NowPlayingWatch {
    static func start() {
        let dn = DistributedNotificationCenter.default()
        dn.addObserver(forName: NSNotification.Name("com.spotify.client.PlaybackStateChanged"), object: nil, queue: .main) { n in send("spotify", n.userInfo) }
        dn.addObserver(forName: NSNotification.Name("com.apple.Music.playerInfo"), object: nil, queue: .main) { n in send("music", n.userInfo) }
        NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didTerminateApplicationNotification, object: nil, queue: .main) { n in
            let id = (n.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication)?.bundleIdentifier
            if id == "com.spotify.client" { emit(["ev": "nowPlaying", "app": "spotify", "state": "stopped"]) }
            if id == "com.apple.Music" { emit(["ev": "nowPlaying", "app": "music", "state": "stopped"]) }
        }
    }

    static func send(_ app: String, _ info: [AnyHashable: Any]?) {
        let raw = (info?["Player State"] as? String ?? "").lowercased()
        let state = raw.contains("play") ? "playing" : raw.contains("pause") ? "paused" : "stopped"
        var ev: [String: Any] = ["ev": "nowPlaying", "app": app, "state": state]
        if let name = info?["Name"] as? String { ev["title"] = name }
        if let artist = info?["Artist"] as? String { ev["artist"] = artist }
        emit(ev)
    }
}

/// When nobody can be using the Mac (screen locked or asleep) or it's in Low Power Mode, the helper's
/// idle work rests: the pointer timer stops and "Hey Watson" lets go of the mic. Both come back after.
enum Rest {
    static var locked = false
    static var screensAsleep = false
    static var resting: Bool { locked || screensAsleep || ProcessInfo.processInfo.isLowPowerModeEnabled }
    static var was = false

    static func start() {
        let ws = NSWorkspace.shared.notificationCenter
        ws.addObserver(forName: NSWorkspace.screensDidSleepNotification, object: nil, queue: .main) { _ in screensAsleep = true; changed() }
        ws.addObserver(forName: NSWorkspace.screensDidWakeNotification, object: nil, queue: .main) { _ in screensAsleep = false; changed() }
        let dn = DistributedNotificationCenter.default()
        dn.addObserver(forName: NSNotification.Name("com.apple.screenIsLocked"), object: nil, queue: .main) { _ in locked = true; changed() }
        dn.addObserver(forName: NSNotification.Name("com.apple.screenIsUnlocked"), object: nil, queue: .main) { _ in locked = false; changed() }
        NotificationCenter.default.addObserver(forName: Notification.Name.NSProcessInfoPowerStateDidChange, object: nil, queue: .main) { _ in changed() }
    }

    static func changed() {
        let now = resting
        guard now != was else { return }
        was = now
        if now {
            PointerWatch.stop()
            voice.disarmGate()
            if voice.wakeMode { voice.endRecognition(cancel: true) } // wakeWanted stays: it comes back
            voice.scheduleEngineStop()
        } else {
            PointerWatch.schedule(0.125)
            if voice.wakeWanted && !voice.listening { voice.startWake() }
        }
        log("Idle work \(now ? "resting" : "back")")
    }
}

/// The watch light: AI apps' on-screen windows (which floats, how big, its title) and the app in front, so Watson can
/// tell when an agent is driving the Mac and when a private app is open meanwhile. Only the apps Watson names are looked
/// at; titles stay in memory (never logged). Every 1.5 s while on; an event only when something changed.
/// Claude Duet's Mac app through the names it gives its parts for assistive tools. It stays in the background: nothing here
/// brings it forward, and only the open chat is read (never its list of chats).
enum Duet {
    static let id = "com.anthropic.aibo.macOS"

    static func root() -> (NSRunningApplication, AXUIElement)? {
        guard AXIsProcessTrusted(), let a = AppHang.app(id) else { return nil }
        let el = AXUIElementCreateApplication(a.processIdentifier)
        AXUIElementSetMessagingTimeout(el, 0.6)
        return (a, el)
    }
    static func ident(_ e: AXUIElement) -> String { AX.string(e, "AXIdentifier") ?? "" }
    static func label(_ e: AXUIElement) -> String {
        for k in [kAXDescriptionAttribute, kAXTitleAttribute] { if let s = AX.string(e, k), !s.isEmpty { return s } }
        return ""
    }

    /// Every part outside the list of chats, until `visit` says stop.
    static func walk(_ app: AXUIElement, _ visit: (AXUIElement, String) -> Bool) {
        var n = 0
        let deadline = Date().addingTimeInterval(1.5)
        func go(_ e: AXUIElement, _ depth: Int) -> Bool {
            n += 1
            if n > 1500 || depth > 40 || Date() > deadline { return false }
            let role = AX.string(e, kAXRoleAttribute) ?? ""
            if role == "AXOutline" || role == "AXMenuBar" { return true }
            if !visit(e, role) { return false }
            for k in AX.children(e) { if !go(k, depth + 1) { return false } }
            return true
        }
        for w in AX.windows(app) { if !go(w, 0) { return } }
    }

    /// The newest approval card that has no outcome yet.
    static func card(_ app: AXUIElement) -> (AXUIElement, String)? {
        var hit: (AXUIElement, String)?
        walk(app) { e, _ in
            guard ident(e).hasPrefix("aibo-approval-card"), !ident(e).hasSuffix("-allowed"), !ident(e).hasSuffix("-folded") else { return true }
            var head = "", done = false
            inside(e) { k, _ in
                if ident(k) == "aibo-approval-headline" { head = label(k).isEmpty ? (AX.string(k, kAXValueAttribute) ?? "") : label(k) }
                if ident(k) == "aibo-approval-outcome" { done = true }
            }
            if !done { hit = (e, head.isEmpty ? label(e) : head) }
            return true
        }
        return hit
    }
    static func inside(_ e: AXUIElement, _ visit: (AXUIElement, String) -> Void) {
        var n = 0
        func go(_ k: AXUIElement, _ d: Int) {
            n += 1
            if n > 200 || d > 20 { return }
            visit(k, AX.string(k, kAXRoleAttribute) ?? "")
            for c in AX.children(k) { go(c, d + 1) }
        }
        for c in AX.children(e) { go(c, 0) }
    }

    static func read() -> [String: Any] {
        guard let (a, app) = root() else { return ["running": false, "box": ""] }
        var out: [String: Any] = ["running": true, "box": "", "front": a.isActive, "typing": false, "call": false, "muted": false]
        var items: [[String: Any]] = []
        walk(app) { e, role in
            let i = ident(e)
            if i == "chat-input" {
                out["box"] = label(e).isEmpty ? (AX.string(e, "AXPlaceholderValue") ?? "Message Claude") : label(e)
                out["empty"] = (AX.string(e, kAXValueAttribute) ?? "").isEmpty
            } else if i == "aibo-typing-bubble" {
                out["typing"] = true
            } else if i == "chat-collection-view" {
                for k in AX.children(e).suffix(16) {
                    let kid = ident(k)
                    if kid == "aibo-typing-bubble" { out["typing"] = true }
                    guard AX.string(k, kAXRoleAttribute) == "AXStaticText" else { continue }
                    items.append(["mine": kid == "aibo-user-bubble", "d": String((AX.string(k, kAXDescriptionAttribute) ?? "").prefix(4000)), "v": String((AX.string(k, kAXValueAttribute) ?? "").prefix(8000))])
                }
            } else if role == "AXButton" {
                let l = label(e).lowercased()
                if l.hasPrefix("end conversation") || l.hasPrefix("end the conversation") { out["call"] = true }
                if l.hasPrefix("unmute") { out["muted"] = true }
            }
            return true
        }
        out["items"] = items
        if let (c, head) = card(app) {
            let lines = words(c)
            var buttons: [String] = []
            inside(c) { k, role in if role == "AXButton", (AX.attr(k, kAXEnabledAttribute) as? Bool) != false { buttons.append(label(k)) } }
            out["ask"] = ["headline": head, "lines": lines, "buttons": buttons]
        }
        return out
    }

    static func send(_ text: String) -> [String: Any] {
        guard !text.isEmpty, let (_, app) = root() else { return ["sent": false] }
        var box: AXUIElement?
        walk(app) { e, _ in if ident(e) == "chat-input" { box = e; return false }; return true }
        guard let box, (AX.string(box, kAXValueAttribute) ?? "").isEmpty else { return ["sent": false] }
        guard AXUIElementSetAttributeValue(box, kAXValueAttribute as CFString, text as CFString) == .success else { return ["sent": false] }
        // Its Send button takes the call button's place a moment after there are words.
        for _ in 0..<20 {
            usleep(100_000)
            guard AX.string(box, kAXValueAttribute) == text else { continue }
            if press("^Send$") {
                for _ in 0..<30 {
                    usleep(100_000)
                    if (AX.string(box, kAXValueAttribute) ?? "").isEmpty { return ["sent": true] }
                }
                return ["sent": false, "typed": true]
            }
        }
        // No Send came up: the box is left as it was, empty.
        AXUIElementSetAttributeValue(box, kAXValueAttribute as CFString, "" as CFString)
        return ["sent": false]
    }

    /// Presses the button whose label matches (outside the list of chats and outside approval cards).
    static func press(_ pattern: String) -> Bool {
        guard let (_, app) = root() else { return false }
        var hit: AXUIElement?
        walk(app) { e, role in
            if role == "AXButton", (AX.attr(e, kAXEnabledAttribute) as? Bool) != false, !ident(e).hasPrefix("aibo-approval"),
               label(e).range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil { hit = e; return false }
            return true
        }
        guard let hit else { return false }
        return AXUIElementPerformAction(hit, kAXPressAction as CFString) == .success
    }

    /// Everything a card says, in its order.
    static func words(_ c: AXUIElement) -> [String] {
        var out: [String] = []
        inside(c) { k, role in if role == "AXStaticText", let v = AX.string(k, kAXValueAttribute), !v.isEmpty { out.append(String(v.prefix(600))) } }
        return out
    }

    /// Pressed only while the card still says exactly what you saw (two cards can share a headline, for other apps).
    static func answer(_ want: String, _ headline: String, _ proof: String) -> Bool {
        guard !want.isEmpty, let (_, app) = root(), let (c, head) = card(app), head == headline, words(c).joined(separator: "\n") == proof else { return false }
        var hit: AXUIElement?
        inside(c) { k, role in if hit == nil, role == "AXButton", label(k) == want, (AX.attr(k, kAXEnabledAttribute) as? Bool) != false { hit = k } }
        guard let hit else { return false }
        return AXUIElementPerformAction(hit, kAXPressAction as CFString) == .success
    }
}

/// An app's own window hung under the notch like one of Watson's panels (Claude Duet's Mac app: only the app itself can use
/// the Mac, its web page can't). Watson only opens, places and hides it; nothing in it is read.
enum AppHang {
    static func app(_ b: String) -> NSRunningApplication? { NSRunningApplication.runningApplications(withBundleIdentifier: b).first }

    /// The app's main window: the one it calls "main", else its main or first one.
    static func window(_ a: NSRunningApplication) -> AXUIElement? {
        let el = AXUIElementCreateApplication(a.processIdentifier)
        AXUIElementSetMessagingTimeout(el, 1)
        let list = AX.windows(el)
        return list.first { AX.string($0, "AXIdentifier") == "main" } ?? list.first { (Windows.frame($0)?.width ?? 0) > 300 }
    }

    static func put(_ w: AXUIElement, _ p0: CGPoint) {
        var p = p0
        if let v = AXValueCreate(.cgPoint, &p) { AXUIElementSetAttributeValue(w, kAXPositionAttribute as CFString, v) }
    }

    static func size(_ w: AXUIElement, _ s0: CGSize) {
        var s = s0
        if let v = AXValueCreate(.cgSize, &s) { AXUIElementSetAttributeValue(w, kAXSizeAttribute as CFString, v) }
    }

    static func dict(_ r: CGRect) -> [String: Double] { ["x": r.minX, "y": r.minY, "w": r.width, "h": r.height] }

    static func hang(_ b: String, _ to: CGRect, still: Bool, front: Bool) throws -> [String: Any] {
        guard AXIsProcessTrusted() else { throw AX.fail(20, "Accessibility permission is off.") }
        app(b)?.unhide()
        // `open` starts a closed app and brings its window back when it was closed.
        if front && (app(b) == nil || app(b).flatMap(window) == nil) { AX.run("/usr/bin/open", ["-b", b]) }
        var w: AXUIElement?
        let until = Date().addingTimeInterval(12)
        while Date() < until {
            w = app(b).flatMap(window)
            if w != nil { break }
            usleep(150_000)
        }
        guard let win = w, let a = app(b) else { throw AX.fail(30, "That app didn't open a window.") }
        if (AX.attr(win, kAXMinimizedAttribute) as? Bool) == true { AXUIElementSetAttributeValue(win, kAXMinimizedAttribute as CFString, kCFBooleanFalse) }
        let before = Windows.frame(win)
        size(win, to.size)
        // Its smallest size may be wider than asked: still centred where it was meant to be.
        let got = Windows.frame(win)?.width ?? to.width
        let x = to.midX - got / 2
        if front { AXUIElementPerformAction(win, kAXRaiseAction as CFString); a.activate() }
        if !still {
            // It eases up to the notch (a few points, 0.2 s): the window itself is drawn by its app, so only its place moves.
            let t0 = Date(), ms = 0.2
            while true {
                let t = min(1, Date().timeIntervalSince(t0) / ms)
                put(win, CGPoint(x: x, y: to.minY + 22 * pow(1 - t, 3)))
                if t >= 1 { break }
                usleep(8000)
            }
        }
        put(win, CGPoint(x: x, y: to.minY))
        size(win, CGSize(width: got, height: to.height))
        var out: [String: Any] = ["at": dict(Windows.frame(win) ?? to)]
        if let before { out["before"] = dict(before) }
        return out
    }

    static func place(_ b: String) -> [String: Any] {
        guard let a = app(b), !a.isHidden else { return ["visible": false, "front": false] }
        let own: Set<String> = ["com.watson.assistant", "com.github.Electron", Bundle.main.bundleIdentifier ?? ""]
        let skip = Set(NSWorkspace.shared.runningApplications.filter { own.contains($0.bundleIdentifier ?? "") }.map { $0.processIdentifier })
        let info = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]) ?? []
        let big = info.filter { w in
            let r = w[kCGWindowBounds as String] as? [String: Any]
            return (w[kCGWindowLayer as String] as? Int) == 0 && !skip.contains(w[kCGWindowOwnerPID as String] as? Int32 ?? 0) && (r?["Width"] as? Double ?? 0) > 300 && (r?["Height"] as? Double ?? 0) > 200
        }
        guard let mine = big.first(where: { ($0[kCGWindowOwnerPID as String] as? Int32) == a.processIdentifier }), let r = mine[kCGWindowBounds as String] as? [String: Any] else { return ["visible": false, "front": false] }
        let front = (big.first?[kCGWindowOwnerPID as String] as? Int32) == a.processIdentifier
        return ["visible": true, "front": front, "at": ["x": r["X"] as? Double ?? 0, "y": r["Y"] as? Double ?? 0, "w": r["Width"] as? Double ?? 0, "h": r["Height"] as? Double ?? 0]]
    }

    static func tuck(_ b: String, _ back: CGRect?) {
        guard let a = app(b) else { return }
        let win = window(a)
        a.hide()
        guard let win, let back, back.width > 200 else { return }
        usleep(250_000)
        size(win, back.size)
        put(win, back.origin)
    }
}

enum AgentWatch {
    static let duet = "com.anthropic.aibo.macOS"
    /// Claude Duet's own "Stop Computer Use" menu command: it can be chosen only while Claude is using this Mac.
    static func duetStop(_ pid: Int32) -> AXUIElement? {
        guard AXIsProcessTrusted() else { return nil }
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 0.25)
        guard let bar = AX.attr(app, kAXMenuBarAttribute) else { return nil }
        for top in AX.children(bar as! AXUIElement).dropFirst().prefix(1) {
            for menu in AX.children(top) {
                for item in AX.children(menu) where AX.string(item, kAXTitleAttribute) == "Stop Computer Use" {
                    return (AX.attr(item, kAXEnabledAttribute) as? Bool) == true ? item : nil
                }
            }
        }
        return nil
    }

    static var apps: Set<String> = []
    static var timer: Timer?
    static var last = ""

    static func set(_ list: [String]) {
        apps = Set(list)
        timer?.invalidate()
        timer = nil
        last = ""
        guard !apps.isEmpty else { return }
        timer = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { _ in tick() }
        timer?.tolerance = 0.5
        tick()
    }

    /// Windows of the watched apps, front to back (all layers when `all`, for the read-only diagnostic).
    static func windows(all: Bool) -> [[String: Any]] {
        let running = NSWorkspace.shared.runningApplications
        var bundleOf: [Int32: (String, String)] = [:]
        for a in running { if let b = a.bundleIdentifier, apps.contains(b) || (b.hasPrefix("com.openai.") && (all || apps.contains("com.openai.chat"))) || all && CONTROLLER_FALLBACK.contains(b) { bundleOf[a.processIdentifier] = (b, a.localizedName ?? b) } }
        guard !bundleOf.isEmpty else { return [] }
        // (Duet's own windows never cover the screen; its menu says whether it's in control, below.)
        let info = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]) ?? []
        var out: [[String: Any]] = []
        var skydive: [Int32: Bool?] = [:]
        for w in info {
            guard let pid = w[kCGWindowOwnerPID as String] as? Int32, let owner = bundleOf[pid],
                  let b = w[kCGWindowBounds as String] as? [String: Any], let bw = b["Width"] as? Double, let bh = b["Height"] as? Double else { continue }
            let (bid, name) = owner
            let layer = w[kCGWindowLayer as String] as? Int ?? 0
            let title = w[kCGWindowName as String] as? String ?? ""
            // A normal window counts only when its title says the app is in control (its chat window never does).
            if !all && layer <= 0 && !saysControl(title) { continue }
            let bx = b["X"] as? Double ?? 0, by = b["Y"] as? Double ?? 0
            let mid = NSPoint(x: bx + bw / 2, y: by + bh / 2)
            let screen = NSScreen.screens.first { s in
                let f = s.frame
                let top = (NSScreen.screens.first?.frame.maxY ?? f.maxY) - f.maxY
                return mid.x >= f.minX && mid.x <= f.maxX && mid.y >= top && mid.y <= top + f.height
            } ?? NSScreen.main
            var one: [String: Any] = ["bundleId": bid, "app": name, "title": title, "layer": layer,
                        "w": Int(bw), "h": Int(bh), "screenW": Int(screen?.frame.width ?? 1), "screenH": Int(screen?.frame.height ?? 1)]
            // Skydive's panel floats and stays open between tasks: whether it offers Stop tells a task from an idle panel.
            if layer > 0, bid.hasPrefix("com.openai.") {
                if skydive[pid] == nil { skydive[pid] = .some(skydiveStop(pid)) }
                if let known = skydive[pid], let stop = known { one["skydive"] = true; one["stop"] = stop }
            }
            out.append(one)
            if out.count >= 24 { break }
        }
        if apps.contains(duet), let a = running.first(where: { $0.bundleIdentifier == duet }), duetStop(a.processIdentifier) != nil {
            out.append(["bundleId": duet, "app": a.localizedName ?? "Claude Duet", "title": "", "layer": 1, "w": 0, "h": 0, "screenW": 1, "screenH": 1, "control": true])
        }
        return out
    }

    /// Skydive's own panel in this app (a window that names itself Skydive, never the main chat window): nil = none
    /// found, else whether it shows a Stop button. Read only, short, and nothing is switched on in the app.
    static func skydiveStop(_ pid: Int32) -> Bool? {
        guard AXIsProcessTrusted() else { return nil }
        let panels = skydivePanels(pid)
        return panels.isEmpty ? nil : panels.contains { skydiveStopButton($0) != nil }
    }

    static func skydivePanels(_ pid: Int32) -> [AXUIElement] {
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 0.25)
        let wins = (AX.attr(app, kAXWindowsAttribute) as? [AXUIElement]) ?? []
        return wins.filter { w in
            AXUIElementSetMessagingTimeout(w, 0.25)
            // The main chat window can hold a chat called "Skydive": a standard window never counts.
            if AX.string(w, kAXSubroleAttribute) == "AXStandardWindow" { return false }
            return [kAXTitleAttribute, kAXDescriptionAttribute].contains { (AX.string(w, $0) ?? "").lowercased().contains("skydive") }
        }
    }

    static func skydiveStopButton(_ window: AXUIElement) -> AXUIElement? {
        var visited = 0
        let deadline = Date().addingTimeInterval(0.4)
        func walk(_ el: AXUIElement, _ depth: Int) -> AXUIElement? {
            visited += 1
            if visited > 500 || depth > 25 || Date() > deadline { return nil }
            if AX.string(el, kAXRoleAttribute) == "AXButton", (AX.attr(el, kAXEnabledAttribute) as? Bool) != false,
               ["stop", "stop task", "stop skydive"].contains(AX.buttonLabel(el).lowercased()) { return el }
            for kid in AX.children(el) { if let hit = walk(kid, depth + 1) { return hit } }
            return nil
        }
        return walk(window, 0)
    }

    static func saysControl(_ title: String) -> Bool {
        let t = title.lowercased()
        return ["skydive", "computer use", "using your computer", "using your mac", "taking control", "in control", "agent mode", "controlling"].contains { t.contains($0) }
    }

    static func tick() {
        let list = windows(all: false)
        let front = NSWorkspace.shared.frontmostApplication
        var frontEv: [String: Any] = ["bundleId": front?.bundleIdentifier ?? "", "app": front?.localizedName ?? ""]
        // The front app's front window title (a bank in a browser tab): only while an AI window is up.
        if !list.isEmpty, let pid = front?.processIdentifier {
            let info = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]) ?? []
            if let t = info.first(where: { ($0[kCGWindowOwnerPID as String] as? Int32) == pid && ($0[kCGWindowLayer as String] as? Int) == 0 })?[kCGWindowName as String] as? String { frontEv["title"] = t }
        }
        let sig = "\(list.map { "\($0["bundleId"]!)|\($0["layer"]!)|\($0["title"]!)|\($0["stop"] as? Bool ?? false)|\(($0["w"] as! Int) / 40)x\(($0["h"] as! Int) / 40)" })|\(list.isEmpty ? "" : "\(frontEv["bundleId"]!)|\(frontEv["title"] ?? "")")"
        guard sig != last else { return }
        last = sig
        emit(["ev": "agentWindows", "list": list, "front": frontEv])
    }
}
/// Used by the diagnostic when Watson hasn't named the apps yet.
let CONTROLLER_FALLBACK: Set<String> = ["com.openai.chat", "com.openai.codex", "com.openai.atlas", "com.anthropic.claudefordesktop", "com.anysphere.sand", "ai.x.grok", "ai.perplexity.comet"]

/// One light timer for the pointer: the hidden island's peek, a full-screen menu bar, and file drags.
enum PointerWatch {
    static var timer: Timer?
    static var interval: TimeInterval = 0.125

    static func stop() {
        timer?.invalidate()
        timer = nil
    }

    static func schedule(_ every: TimeInterval) {
        guard !Rest.resting else { return stop() }
        guard timer == nil || interval != every else { return }
        timer?.invalidate()
        interval = every
        timer = Timer.scheduledTimer(withTimeInterval: every, repeats: true) { _ in
            let p = NSEvent.mouseLocation
            MenuBarWatch.tick(p)
            DragWatch.tick()
            ClipboardWatch.tick()
            // Re-attach when Notification Center restarted (a new process), checked about every 2 s.
            NotificationWatch.ticks += 1
            if NotificationWatch.on && NotificationWatch.ticks % 16 == 0 { NotificationWatch.attach() } // every ~2–4 s, never every tick
            // Quicker while something is happening (at the top edge, the button held), calm otherwise.
            let topNear = NSScreen.screens.contains { NSMouseInRect(p, $0.frame, false) && $0.frame.maxY - p.y < 40 }
            let busy = DragWatch.active || NSEvent.pressedMouseButtons & 1 == 1 || ((MenuBarWatch.enabled || MenuBarWatch.peek) && topNear)
            schedule(busy ? 0.04 : 0.125)
        }
        // Lets macOS group the helper's wake-ups with others (less battery at rest).
        timer?.tolerance = every * 0.3
    }
}

Rest.start()
NowPlayingWatch.start()
var calendarChangedPending = false
NotificationCenter.default.addObserver(forName: .EKEventStoreChanged, object: eventStore, queue: .main) { _ in
    guard !calendarChangedPending else { return }
    calendarChangedPending = true
    DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
        calendarChangedPending = false
        emit(["ev": "calendarChanged"])
    }
}
PointerWatch.schedule(0.125)

// Read stdin on a background thread; handle commands on the main thread.
Thread.detachNewThread {
    while let line = readLine(strippingNewline: true) {
        guard let data = line.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { continue }
        DispatchQueue.main.async { handle(obj) }
    }
    // Electron went away: the Mac's sound comes back first if a dictation had muted it.
    DispatchQueue.main.sync { SystemMute.shared.releaseNow() }
    exit(0)
}

SystemMute.shared.restoreLeftover()
emit(["ev": "ready", "permissions": permissions()])
RunLoop.main.run()

// MARK: - Muting the Mac while dictating
// Ported from Coucou's SystemMute.swift (MIT, Louis Raillé: THIRD_PARTY_NOTICES.md).

/// Silences what the Mac plays (a video, music) while the user dictates, so the mic hears only them; the
/// sound comes back as it was when the listen ends. Every output in use is muted or, without a mute, set
/// to volume 0. Only what Watson changed is put back (a device already muted stays muted). What was
/// changed is also saved, so a crash in the middle of a dictation is undone at the next start. Main thread.
final class SystemMute {
    static let shared = SystemMute()
    private static let leftoverKey = "watsonMuteLeftover"
    private static let defaults = UserDefaults(suiteName: "app.watsonvoice.helper") ?? .standard

    private struct Change: Codable {
        let uid: String
        var muted = false
        var volumes: [UInt32: Float32] = [:]
    }

    private var changes: [Change]?
    private var pending: DispatchWorkItem?
    /// Watson muted the Mac for a dictation right now (that silence isn't the user's).
    var engaged: Bool { changes != nil }

    /// Mutes in `delay` seconds (Watson's own start sound is heard first). A release still waiting is
    /// called off, so a listen that follows another keeps the silence.
    func engage(after delay: Double) {
        pending?.cancel(); pending = nil
        guard changes == nil else { return }
        let work = DispatchWorkItem { [weak self] in self?.pending = nil; self?.muteNow() }
        pending = work
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
    }

    /// Gives the sound back a moment later (a listen that restarts at once doesn't let a note through).
    func release(after delay: Double) {
        pending?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.pending = nil; self?.restoreNow() }
        pending = work
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
    }

    /// Quitting: put the sound back at once (a fade would outlive the helper).
    func releaseNow() {
        pending?.cancel(); pending = nil
        restoreNow(instant: true)
    }

    /// At start: a dictation cut short by a crash left the Mac muted. Put it back.
    func restoreLeftover() {
        guard changes == nil, let data = Self.defaults.data(forKey: Self.leftoverKey),
              let left = try? JSONDecoder().decode([Change].self, from: data) else { return }
        changes = left
        restoreNow()
        log("Put back the sound a dictation had muted before the helper stopped.")
    }

    /// How low the Mac's sound goes while you dictate: turned down, never silenced (a hard mute felt like the sound broke).
    private static let dipTo: Float32 = 0.35
    /// A fade in progress is called off by the next one.
    private var fadeGen = 0

    /// Fades each output's volume from where it is to `targets` over `seconds` (small steps, so it sounds like a hand on
    /// the knob, not a jump). `onlyIf` skips an element the user changed meanwhile.
    private func fade(_ steps: [(AudioObjectID, UInt32, Float32, Float32)], seconds: Double, done: (() -> Void)? = nil) {
        fadeGen += 1
        let gen = fadeGen
        let count = max(1, Int(seconds / 0.03))
        for i in 1...count {
            DispatchQueue.main.asyncAfter(deadline: .now() + Double(i) * seconds / Double(count)) { [weak self] in
                guard let self, gen == self.fadeGen else { return }
                // Ease in-out: slow at both ends.
                let t = Float32(i) / Float32(count)
                let e = t < 0.5 ? 2 * t * t : 1 - pow(-2 * t + 2, 2) / 2
                for (device, element, from, to) in steps { _ = Self.setVolume(device, element, from + (to - from) * e) }
                if i == count { done?() }
            }
        }
    }

    private func muteNow() {
        var done: [Change] = []
        var steps: [(AudioObjectID, UInt32, Float32, Float32)] = []
        for device in Self.devicesToMute() {
            guard let uid = Self.uid(of: device), !Self.isMuted(device) else { continue }
            var change = Change(uid: uid)
            for element in Self.volumeElements(device) {
                guard let volume = Self.volume(device, element), volume > 0.02 else { continue }
                change.volumes[element] = volume
                steps.append((device, element, volume, volume * Self.dipTo))
            }
            if !change.volumes.isEmpty { done.append(change) }
        }
        changes = done
        if !done.isEmpty, let data = try? JSONEncoder().encode(done) { Self.defaults.set(data, forKey: Self.leftoverKey) }
        fade(steps, seconds: 0.35)
    }

    private func restoreNow(instant: Bool = false) {
        guard let list = changes else { return }
        changes = nil
        var steps: [(AudioObjectID, UInt32, Float32, Float32)] = []
        for change in list {
            guard let device = Self.device(uid: change.uid) else { continue }
            if change.muted { _ = Self.setMute(device, false) }
            for (element, volume) in change.volumes {
                guard let now = Self.volume(device, element) else { continue }
                // Moved by the user while it was down (above where it was, or below Watson's dip): theirs, left alone.
                if now > volume + 0.02 || now < volume * Self.dipTo - 0.08 { continue }
                steps.append((device, element, now, volume))
            }
        }
        Self.defaults.removeObject(forKey: Self.leftoverKey)
        if instant {
            fadeGen += 1
            for (device, element, _, to) in steps { _ = Self.setVolume(device, element, to) }
        } else { fade(steps, seconds: 0.6) }
    }

    // MARK: - Devices

    /// The device sound goes to, the one for alerts, and every other output something is playing
    /// on (a call app set to its own headset). Aggregate devices, such as the one the notes record
    /// the Mac's sound with, are left alone unless sound goes to them by default.
    static func devicesToMute() -> [AudioObjectID] {
        var list: [AudioObjectID] = []
        for selector in [kAudioHardwarePropertyDefaultOutputDevice, kAudioHardwarePropertyDefaultSystemOutputDevice] {
            if let device = systemDevice(selector), !list.contains(device) { list.append(device) }
        }
        for device in allDevices() where !list.contains(device) && hasOutput(device) && isRunning(device) && !isAggregate(device) {
            list.append(device)
        }
        return list
    }

    static func address(_ selector: AudioObjectPropertySelector,
                                _ scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal,
                                _ element: AudioObjectPropertyElement = kAudioObjectPropertyElementMain) -> AudioObjectPropertyAddress {
        AudioObjectPropertyAddress(mSelector: selector, mScope: scope, mElement: element)
    }

    static func systemDevice(_ selector: AudioObjectPropertySelector) -> AudioObjectID? {
        var where_ = address(selector)
        var device = AudioObjectID(kAudioObjectUnknown)
        var size = UInt32(MemoryLayout<AudioObjectID>.size)
        let status = AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &where_, 0, nil, &size, &device)
        return status == noErr && device != AudioObjectID(kAudioObjectUnknown) ? device : nil
    }

    static func allDevices() -> [AudioObjectID] {
        var where_ = address(kAudioHardwarePropertyDevices)
        let system = AudioObjectID(kAudioObjectSystemObject)
        var size: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(system, &where_, 0, nil, &size) == noErr, size > 0 else { return [] }
        var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
        guard AudioObjectGetPropertyData(system, &where_, 0, nil, &size, &ids) == noErr else { return [] }
        return ids
    }

    static func hasOutput(_ device: AudioObjectID) -> Bool {
        var where_ = address(kAudioDevicePropertyStreams, kAudioObjectPropertyScopeOutput)
        var size: UInt32 = 0
        return AudioObjectGetPropertyDataSize(device, &where_, 0, nil, &size) == noErr && size > 0
    }

    static func isRunning(_ device: AudioObjectID) -> Bool {
        (uint32(device, address(kAudioDevicePropertyDeviceIsRunningSomewhere)) ?? 0) != 0
    }

    static func isAggregate(_ device: AudioObjectID) -> Bool {
        uint32(device, address(kAudioDevicePropertyTransportType)) == kAudioDeviceTransportTypeAggregate
    }

    static func uid(of device: AudioObjectID) -> String? {
        var where_ = address(kAudioDevicePropertyDeviceUID)
        var uid: CFString = "" as CFString
        var size = UInt32(MemoryLayout<CFString>.stride)
        let status = withUnsafeMutablePointer(to: &uid) { AudioObjectGetPropertyData(device, &where_, 0, nil, &size, $0) }
        return status == noErr ? uid as String : nil
    }

    static func device(uid: String) -> AudioObjectID? {
        var where_ = address(kAudioHardwarePropertyTranslateUIDToDevice)
        var cfUID = uid as CFString
        var device = AudioObjectID(kAudioObjectUnknown)
        var size = UInt32(MemoryLayout<AudioObjectID>.size)
        let status = withUnsafePointer(to: &cfUID) { qualifier in
            AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &where_,
                                       UInt32(MemoryLayout<CFString>.size), qualifier, &size, &device)
        }
        return status == noErr && device != AudioObjectID(kAudioObjectUnknown) ? device : nil
    }

    // MARK: - Mute and volume

    static func uint32(_ object: AudioObjectID, _ address: AudioObjectPropertyAddress) -> UInt32? {
        var where_ = address
        guard AudioObjectHasProperty(object, &where_) else { return nil }
        var value: UInt32 = 0
        var size = UInt32(MemoryLayout<UInt32>.size)
        return AudioObjectGetPropertyData(object, &where_, 0, nil, &size, &value) == noErr ? value : nil
    }

    static func settable(_ object: AudioObjectID, _ address: AudioObjectPropertyAddress) -> Bool {
        var where_ = address
        guard AudioObjectHasProperty(object, &where_) else { return false }
        var ok: DarwinBoolean = false
        return AudioObjectIsPropertySettable(object, &where_, &ok) == noErr && ok.boolValue
    }

    static func canSetMute(_ device: AudioObjectID) -> Bool {
        settable(device, address(kAudioDevicePropertyMute, kAudioObjectPropertyScopeOutput))
    }

    static func isMuted(_ device: AudioObjectID) -> Bool {
        (uint32(device, address(kAudioDevicePropertyMute, kAudioObjectPropertyScopeOutput)) ?? 0) != 0
    }

    static func setMute(_ device: AudioObjectID, _ on: Bool) -> Bool {
        var where_ = address(kAudioDevicePropertyMute, kAudioObjectPropertyScopeOutput)
        var value: UInt32 = on ? 1 : 0
        return AudioObjectSetPropertyData(device, &where_, 0, nil, UInt32(MemoryLayout<UInt32>.size), &value) == noErr
    }

    /// The main volume when the device has one, else each channel's.
    static func volumeElements(_ device: AudioObjectID) -> [UInt32] {
        func volumeAddress(_ element: UInt32) -> AudioObjectPropertyAddress {
            address(kAudioDevicePropertyVolumeScalar, kAudioObjectPropertyScopeOutput, element)
        }
        if settable(device, volumeAddress(kAudioObjectPropertyElementMain)) { return [kAudioObjectPropertyElementMain] }
        return Array(UInt32(1)...UInt32(8)).filter { settable(device, volumeAddress($0)) }
    }

    static func volume(_ device: AudioObjectID, _ element: UInt32) -> Float32? {
        var where_ = address(kAudioDevicePropertyVolumeScalar, kAudioObjectPropertyScopeOutput, element)
        var value: Float32 = 0
        var size = UInt32(MemoryLayout<Float32>.size)
        return AudioObjectGetPropertyData(device, &where_, 0, nil, &size, &value) == noErr ? value : nil
    }

    static func setVolume(_ device: AudioObjectID, _ element: UInt32, _ value: Float32) -> Bool {
        var where_ = address(kAudioDevicePropertyVolumeScalar, kAudioObjectPropertyScopeOutput, element)
        var value = value
        return AudioObjectSetPropertyData(device, &where_, 0, nil, UInt32(MemoryLayout<Float32>.size), &value) == noErr
    }
}
