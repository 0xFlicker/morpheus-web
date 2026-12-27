// Compiled alongside the Apple runtime by verify-swift-gameplay.ts.
// No player, persistence, or media services are started.
import Foundation

private struct Startup: Encodable {
    let save: LivingSaveSessionEnvelope
    let states: [[Int]]
}

private struct Action: Encodable {
    let index: Int
    let enabled: Bool
    let updates: [[Int]]
    let transition: [Int]
    let sample: [Int]
}

private struct SceneCheck: Encodable {
    let id: Int
    let casts: [Int]
    let active: [Int]
    let hits: [[Int]]
    let back: [Int]
    let carried: Int
    let actions: [Action]
    let completions: [[Int]]
}

@main
struct GameplayReference {
    @MainActor
    static func main() async throws {
        let resources = URL(fileURLWithPath: CommandLine.arguments[1])
        let map = try MorpheusMap(data: Data(contentsOf: resources.appending(path: "morpheus.map.json")))
        let boot = try JSONDecoder().decode(
            MorpheusBootstrap.self, from: Data(contentsOf: resources.appending(path: "morpheus.bootstrap.json"))
        )
        let runtime = try SceneRuntime(map: map, bootstrap: boot)
        let coordinator = SceneTransitionCoordinator(runtime: runtime, prepareDestination: { _ in })
        let encoder = JSONEncoder()
        try runtime.startFreshSession()
        let startup = Startup(
            save: try runtime.makeGenesisLivingSave(resumePointID: "parity", savedAt: 0),
            states: try map.gameStateDefinitions.sorted { $0.stateID < $1.stateID }.map { definition in
                [definition.stateID, definition.initialValue, definition.minimumValue, definition.maximumValue,
                 definition.wraps ? 1 : 0, try runtime.gameState.value(for: definition.stateID)]
            }
        )
        print(String(decoding: try encoder.encode(startup), as: UTF8.self))
        let hitTester = HotspotHitTester()
        for scene in map.allScenes where scene.sceneID > 0 {
            try runtime.startFreshSession()
            try runtime.warp(to: scene.sceneID)
            guard let presentation = runtime.presentation() else {
                fatalError("Missing presentation for \(scene.sceneID)")
            }
            let authored = runtime.authoredHotspots(for: scene.sceneID)
            let active = authored.indices.filter { presentation.hotspots.contains(authored[$0]) }
            // Include the two inclusive corners and a point just outside.
            // Compare ordered matches, including any overlapping controls.
            let hits = authored.flatMap { hotspot in
                let r = hotspot.rectangle
                return [(r.left, r.top), (r.right, r.bottom), (r.right + 1, r.bottom + 1)].map { x, y in
                    hitTester.hits(
                        authoredPosition: .init(top: y, left: x), hotspots: presentation.hotspots
                    ).map { hit in authored.firstIndex(of: hit)! }
                }
            }
            let back = runtime.goBackActionPosition(in: presentation)
            var actions: [Action] = []
            for (index, hotspot) in authored.enumerated() {
                // Cursor declarations have no input event. System commands are
                // handled by the app shell, outside HotspotActionRuntime.
                guard hotspot.gesture != HotspotGesture.mouseNone.rawValue, hotspot.actionType != 99 else { continue }
                for enabled in hotspot.actionType == 0 ? [true, false] : [true] {
                    var engine = HotspotActionRuntime()
                    var state = runtime.gameState
                    let r = hotspot.rectangle
                    let result = engine.execute(
                        hotspot: hotspot, sourceScene: scene, map: map, gameState: &state,
                        currentYaw: 123, previousSceneID: boot.initialSceneId, returnSceneID: boot.initialSceneId,
                        transitionsEnabled: enabled, mouseIsDown: true,
                        interaction: .init(
                            currentPosition: .init(top: r.bottom, left: r.right),
                            startingPosition: .init(top: (r.top + r.bottom) / 2, left: (r.left + r.right) / 2),
                            initialValue: (try? state.value(for: hotspot.parameter1)) ?? 0
                        )
                    )
                    if case let .diagnostic(error) = result { throw error }
                    var updates: [[Int]] = []
                    for id in Set(result.changedStateIDs).sorted() {
                        let value = try state.value(for: id)
                        if value != (try runtime.gameState.value(for: id)) { updates.append([id, value]) }
                    }
                    var sample: [Int] = []
                    if case let .scripted(effect) = result, case let .playMovieFrame(id, frame) = effect.mediaCommand {
                        sample = [id, frame]
                    }
                    actions.append(Action(
                        index: index, enabled: enabled, updates: updates,
                        transition: result.transition.map { [$0.destinationSceneID, $0.style == .dissolve ? 1 : 0, $0.entryYaw] } ?? [],
                        sample: sample
                    ))
                }
            }
            var completions: [[Int]] = []
            for entry in scene.casts {
                guard case let .reference(id) = entry, let cast = map.cast(id: id),
                      cast.type == "MovieSpecialCast" || cast.type == "PanoAnim" else { continue }
                try runtime.warp(to: scene.sceneID)
                runtime.updateView(authoredYaw: 123, pitch: 0)
                let result = await coordinator.completeCast(cast)
                if case let .diagnostic(error) = result { throw error }
                if let move = result.transition {
                    let row = [id, move.destinationSceneID, move.style == .dissolve ? 1 : 0, runtime.yaw]
                    if !completions.contains(row) { completions.append(row) }
                }
            }
            let check = SceneCheck(
                id: scene.sceneID, casts: presentation.casts.map(\.castID), active: active, hits: hits,
                back: back.map { [$0.left, $0.top] } ?? [],
                carried: MorpheusCarriedItem.cursorID(in: presentation.hotspots) ?? 0,
                actions: actions, completions: completions
            )
            print(String(decoding: try encoder.encode(check), as: UTF8.self))
        }
    }
}
