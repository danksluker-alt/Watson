import AVFoundation
import QuartzCore
import Speech

// Listening and speaking. A listen ends by itself after a short pause in what you say (or a tap), then the
// words go to Watson. Answers are read in the most natural voice the iPhone has for your language.

final class Voice: NSObject {
    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var silence: Timer?
    private var heard = ""
    private var finished = false
    private let synth = AVSpeechSynthesizer()
    private var onFinal: ((String) -> Void)?
    var onSpeakingDone: (() -> Void)?
    /// The mic's loudness while listening (0…1), about 20 times a second.
    var onLevel: ((Double) -> Void)?
    private var lastLevelAt = 0.0

    override init() {
        super.init()
        synth.delegate = self
    }

    var isListening: Bool { engine.isRunning }

    /// Asks for the microphone and speech recognition the first time.
    func authorize() async -> Bool {
        let speech = await withCheckedContinuation { cont in
            SFSpeechRecognizer.requestAuthorization { cont.resume(returning: $0 == .authorized) }
        }
        let mic = await AVAudioApplication.requestRecordPermission()
        return speech && mic
    }

    /// Starts listening; `onPartial` gets the words as they come, `onFinal` once you stop talking.
    func listen(onPartial: @escaping (String) -> Void, onFinal: @escaping (String) -> Void) throws {
        stopSpeaking()
        cancel()
        guard let recognizer = SFSpeechRecognizer(locale: Locale.current) ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US")), recognizer.isAvailable else {
            throw ToolError.bad("Speech recognition isn't available right now.")
        }
        self.onFinal = onFinal
        heard = ""
        finished = false
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .measurement, options: [.duckOthers, .defaultToSpeaker, .allowBluetoothHFP])
        try session.setActive(true, options: .notifyOthersOnDeactivation)

        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.addsPunctuation = true
        if recognizer.supportsOnDeviceRecognition { request.requiresOnDeviceRecognition = true }
        self.request = request

        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self, weak request] buffer, _ in
            request?.append(buffer)
            self?.measure(buffer)
        }
        engine.prepare()
        try engine.start()

        task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                if let result {
                    self.heard = result.bestTranscription.formattedString
                    onPartial(self.heard)
                    // A pause after some words: that's the end of what was said.
                    self.silence?.invalidate()
                    self.silence = Timer.scheduledTimer(withTimeInterval: 1.4, repeats: false) { [weak self] _ in self?.finish() }
                    if result.isFinal { self.finish() }
                } else if error != nil {
                    self.finish()
                }
            }
        }
        // Nothing said at all: give up after a while.
        silence = Timer.scheduledTimer(withTimeInterval: 8, repeats: false) { [weak self] _ in self?.finish() }
    }

    /// Loudness of one buffer, dB-scaled to 0…1 (like the Mac's mic level), sent ~20 times a second.
    private func measure(_ buffer: AVAudioPCMBuffer) {
        guard let data = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return }
        let now = CACurrentMediaTime()
        guard now - lastLevelAt > 0.05 else { return }
        lastLevelAt = now
        var sum: Float = 0
        for i in 0..<Int(buffer.frameLength) { sum += data[i] * data[i] }
        let rms = (sum / Float(buffer.frameLength)).squareRoot()
        let db = 20 * log10(max(rms, 0.000_01))
        let level = Double(max(0, min(1, (db + 50) / 40)))
        DispatchQueue.main.async { self.onLevel?(level) }
    }

    /// Ends the listen and hands over what was heard (nothing, if nothing was said).
    func finish() {
        guard !finished else { return }
        finished = true
        let words = heard.trimmingCharacters(in: .whitespacesAndNewlines)
        cancel()
        onFinal?(words)
        onFinal = nil
    }

    /// Stops the mic without sending anything.
    func cancel() {
        silence?.invalidate()
        silence = nil
        if engine.isRunning {
            engine.stop()
            engine.inputNode.removeTap(onBus: 0)
        }
        request?.endAudio()
        task?.cancel()
        request = nil
        task = nil
    }

    // MARK: Speaking

    func speak(_ text: String) {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        try? session.setActive(true)
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = Self.bestVoice()
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate * 1.04
        synth.speak(utterance)
    }

    func stopSpeaking() {
        if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
    }

    var isSpeaking: Bool { synth.isSpeaking }

    /// The most natural voice for the user's language: premium, then enhanced, then any.
    static func bestVoice() -> AVSpeechSynthesisVoice? {
        let lang = Locale.current.language.languageCode?.identifier ?? "en"
        let voices = AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix(lang) }
        let regional = voices.filter { $0.language == AVSpeechSynthesisVoice.currentLanguageCode() }
        let pool = regional.isEmpty ? voices : regional
        return pool.first(where: { $0.quality == .premium }) ?? pool.first(where: { $0.quality == .enhanced }) ?? pool.first ?? AVSpeechSynthesisVoice(language: AVSpeechSynthesisVoice.currentLanguageCode())
    }
}

extension Voice: AVSpeechSynthesizerDelegate {
    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        DispatchQueue.main.async { self.onSpeakingDone?() }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { self.onSpeakingDone?() }
    }
}
