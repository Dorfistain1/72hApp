/*
 * Copyright 2026 The 72hApp Authors
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

package cz.app72h.asistent.core

/**
 * An answer engine behind the [Assistant] interface: [CardSearchAssistant] or [SkillAssistant].
 *
 * [id] is how a choice is stored, so renaming a constant does not lose it.
 */
enum class AnswerEngine(val id: String) {
  CARD_SEARCH("card_search"),
  SKILLS("skills");

  companion object {
    /** The engine for a model whose [Tier] is not known. */
    val DEFAULT = CARD_SEARCH

    fun fromId(id: String?): AnswerEngine? = entries.firstOrNull { it.id == id }
  }
}

/** What the team chose on the developer screen; null means "not chosen". */
data class DeveloperChoice(
  val engineId: String? = null,
  val modelName: String? = null,
  /** The app acts as on a phone too weak for the Assistant; see [DeveloperOptions.device]. */
  val weakPhone: Boolean = false,
)

/** The RAM a simulated weak phone has: below every Assistant [Tier], so it gets Tips only. */
const val WEAK_PHONE_RAM_GB = 4

/** Where the [DeveloperChoice] is kept between app starts. */
interface DeveloperChoiceStore {
  fun read(): DeveloperChoice

  fun write(choice: DeveloperChoice)
}

/**
 * The choices made on the developer screen. Only the `dev` build has that screen: in `prod`
 * nothing is stored and nothing stored is ever applied.
 */
class DeveloperOptions(private val flavour: Flavour, private val store: DeveloperChoiceStore) {
  /** The engines the developer screen lets the team choose from; none in `prod`. */
  val offeredEngines: List<AnswerEngine> =
    if (flavour.hasDeveloperScreen) AnswerEngine.entries.toList() else emptyList()

  /**
   * The engine that answers the Citizen's questions: the one chosen on the developer screen, else
   * [default], the engine of the chat model's [Tier].
   */
  fun engine(default: AnswerEngine = AnswerEngine.DEFAULT): AnswerEngine {
    if (!flavour.hasDeveloperScreen) return default
    return AnswerEngine.fromId(store.read().engineId) ?: default
  }

  fun chooseEngine(engine: AnswerEngine) {
    if (!flavour.hasDeveloperScreen) return
    store.write(store.read().copy(engineId = engine.id))
  }

  /** The model the team chose, if it is one of the [offered] model names. */
  fun preferredModel(offered: List<String>): String? {
    if (!flavour.hasDeveloperScreen) return null
    return store.read().modelName?.takeIf { it in offered }
  }

  fun chooseModel(name: String) {
    if (!flavour.hasDeveloperScreen) return
    store.write(store.read().copy(modelName = name))
  }

  /**
   * Whether the team made this phone act as one too weak for the Assistant, so the Tips-only tier
   * can be checked on a strong phone. Never in `prod`.
   */
  fun simulatesWeakPhone(): Boolean = flavour.hasDeveloperScreen && store.read().weakPhone

  fun simulateWeakPhone(on: Boolean) {
    if (!flavour.hasDeveloperScreen) return
    store.write(store.read().copy(weakPhone = on))
  }

  /** The phone as the app treats it: with [WEAK_PHONE_RAM_GB] of RAM while a weak phone is simulated. */
  fun device(real: Device): Device =
    if (simulatesWeakPhone()) real.copy(ramGb = WEAK_PHONE_RAM_GB) else real
}
