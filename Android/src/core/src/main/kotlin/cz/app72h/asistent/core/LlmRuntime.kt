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
   */
  suspend fun generate(prompt: LlmPrompt, onText: (String) -> Unit): String
}

data class LlmPrompt(
  val systemInstruction: String,
  /** Earlier turns of the conversation, oldest first. */
  val history: List<Turn>,
  /** The Citizen's message to reply to. */
  val message: String,
  /** The runtime stops the reply after this many tokens; null for no limit. */
  val maxOutputTokens: Int? = null,
)
