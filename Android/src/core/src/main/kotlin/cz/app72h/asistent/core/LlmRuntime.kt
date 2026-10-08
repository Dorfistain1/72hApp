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
 * The on-device LLM, as the answer engines see it. The real implementation (LiteRT-LM) lives in
 * the Android layer; tests use a fake.
 */
interface LlmRuntime {
  /**
   * Generates the model's reply to [prompt], starting from a fresh conversation each time.
   * [onText] receives the reply piece by piece; the whole reply is returned at the end.
   *
   * While it replies, the model may load any of [LlmPrompt.skills] through function calling
   * ([LOAD_SKILL_TOOL_NAME]); each Skill it loads is passed to [onSkillLoaded] and its
   * instructions go back to the model. A name the prompt does not offer loads nothing.
   */
  suspend fun generate(
    prompt: LlmPrompt,
    onSkillLoaded: (Skill) -> Unit = {},
    onText: (String) -> Unit,
  ): String
}

data class LlmPrompt(
  val systemInstruction: String,
  /** Earlier turns of the conversation, oldest first. */
  val history: List<Turn>,
  /** The Citizen's message to reply to. */
  val message: String,
  /** The runtime stops the reply after this many tokens; null for no limit. */
  val maxOutputTokens: Int? = null,
  /** The Skills the model may load while it replies; none for a model without function calling. */
  val skills: List<Skill> = emptyList(),
)

/**
 * A Knowledge Card as an Edge Gallery Skill. The prompt lists only [name] and [description]; the
 * model loads the [instructions] through function calling when the question needs them.
 */
data class Skill(val name: String, val description: String, val instructions: String)

/**
 * The function the model calls to load a Skill, with the Skill's name as its one argument. The
 * Android layer's `LoadSkillTool` provides it under this name.
 */
const val LOAD_SKILL_TOOL_NAME = "load_skill"
