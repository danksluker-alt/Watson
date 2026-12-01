import SwiftUI

struct SettingsView: View {
    @EnvironmentObject var model: WatsonModel
    @Environment(\.dismiss) private var dismiss
    @State private var key = ""
    @State private var confirmClear = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    SecureField(model.hasKey ? "Saved in Keychain · paste to replace" : "sk-ant-…", text: $key)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Button(model.hasKey ? "Replace key" : "Save key") {
                        model.saveKey(key)
                        key = ""
                    }
                    .disabled(key.trimmingCharacters(in: .whitespaces).isEmpty)
                    if model.hasKey {
                        Button("Remove key", role: .destructive) { model.saveKey("") }
                    }
                } header: {
                    Text("Claude API key")
                } footer: {
                    Text("Watson's brain. The key stays in this iPhone's Keychain and is only sent to Anthropic. Get one at console.anthropic.com.")
                }

                Section("Voice") {
                    Toggle("Speak answers", isOn: Binding(get: { !model.muted }, set: { model.muted = !$0 }))
                }

                Section {
                    Text("Add the Watson widget to your Home Screen or Lock Screen: tap it to talk. In the Shortcuts app, “Ask Watson” can go on the Action button.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                } header: {
                    Text("Quick access")
                }

                Section {
                    Button("Delete all history…", role: .destructive) { confirmClear = true }
                        .confirmationDialog("Delete the whole conversation on this iPhone?", isPresented: $confirmClear, titleVisibility: .visible) {
                            Button("Delete all history", role: .destructive) { model.clearHistory() }
                        }
                }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
        }
    }
}
