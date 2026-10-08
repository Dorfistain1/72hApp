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

package cz.app72h.asistent.runtime

import cz.app72h.asistent.agent.AgentEvent
import cz.app72h.asistent.agent.AgentExecutionContext
import cz.app72h.asistent.agent.AgentRequest
import cz.app72h.asistent.agent.AgentRuntimeConfig
import cz.app72h.asistent.agent.AgentRuntimeExecutor
import cz.app72h.asistent.core.LlmPrompt
import cz.app72h.asistent.core.LlmRuntime
import cz.app72h.asistent.core.Skill
import cz.app72h.asistent.core.Speaker
import cz.app72h.asistent.data.Model
import cz.app72h.asistent.skills.PromptSkillsProvider
import cz.app72h.asistent.tools.LoadSkillTool
import com.google.ai.edge.litertlm.Message

class LlmGenerationException(message: String) : Exception(message)

/**
 * [LlmRuntime] on LiteRT-LM, through the chat's [AgentRuntimeExecutor]. Every prompt starts a
 * fresh LiteRT-LM conversation seeded with the prompt's history, because the answer engine puts
 * different Knowledge Cards into the system instruction for each question.
 *
 * If generation is interrupted ([AgentRuntimeExecutor.interrupt]), the text generated so far is
 * returned. That is also how [LlmPrompt.maxOutputTokens] is enforced: LiteRT-LM streams about one
 * token per piece, so generation is interrupted after that many pieces.
 *
 * A prompt's Skills are offered through Edge Gallery's [LoadSkillTool] for that conversation only.
 */
class AgentExecutorLlmRuntime(
  private val executor: AgentRuntimeExecutor,
  private val model: Model,
  private val taskId: String,
  private val sessionId: String,
) : LlmRuntime {
  override suspend fun generate(
    prompt: LlmPrompt,
    onSkillLoaded: (Skill) -> Unit,
    onText: (String) -> Unit,
  ): String {
    // LiteRT-LM calls the tool itself and gives its result back to the model.
    val tools =
      if (prompt.skills.isEmpty()) emptyList()
      else listOf(LoadSkillTool(PromptSkillsProvider(prompt.skills, onSkillLoaded)))
    executor.resetSession(
      AgentRuntimeConfig(
        model = model,
        taskId = taskId,
        sessionId = sessionId,
        systemInstruction = prompt.systemInstruction,
        initialMessages =
          prompt.history.map {
            when (it.speaker) {
              Speaker.CITIZEN -> Message.user(it.text)
              Speaker.ASSISTANT -> Message.model(it.text)
            }
          },
        tools = tools,
      )
    )
    val reply = StringBuilder()
    var pieces = 0
    val maxPieces = prompt.maxOutputTokens ?: Int.MAX_VALUE
    val request =
      AgentRequest(query = prompt.message, metadata = mapOf(AgentRequest.SESSION_ID to sessionId))
    executor.executeStream(AgentExecutionContext(), request).collect { event ->
      when (event) {
        is AgentEvent.StreamToken ->
          // Pieces still arriving after the interrupt are dropped.
          if (event.token.isNotEmpty() && pieces < maxPieces) {
            reply.append(event.token)
            onText(event.token)
            if (++pieces == maxPieces) executor.interrupt()
          }
        is AgentEvent.Error -> throw LlmGenerationException(event.errorMessage)
        else -> {}
      }
    }
    return reply.toString()
  }
}
