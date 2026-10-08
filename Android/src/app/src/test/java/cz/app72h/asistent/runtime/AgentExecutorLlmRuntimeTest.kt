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

import android.content.Context
import cz.app72h.asistent.agent.AgentEvent
import cz.app72h.asistent.agent.AgentExecutionContext
import cz.app72h.asistent.agent.AgentRequest
import cz.app72h.asistent.agent.AgentResponse
import cz.app72h.asistent.agent.AgentRuntimeConfig
import cz.app72h.asistent.agent.AgentRuntimeExecutor
import cz.app72h.asistent.core.LlmPrompt
import cz.app72h.asistent.core.Skill
import cz.app72h.asistent.data.Model
import cz.app72h.asistent.tools.LoadSkillTool
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The answer's token limit and Skills, on a fake LiteRT-LM executor. */
class AgentExecutorLlmRuntimeTest {
  private val executor = FakeExecutor(pieces = listOf("a", "b", "c", "d", "e"))
  private val runtime =
    AgentExecutorLlmRuntime(executor, Model(name = "test"), taskId = "task", sessionId = "session")

  private fun generate(maxOutputTokens: Int?): Pair<String, List<String>> {
    val streamed = mutableListOf<String>()
    val prompt = LlmPrompt("system", emptyList(), "question", maxOutputTokens)
    val reply = runBlocking { runtime.generate(prompt) { streamed += it } }
    return reply to streamed
  }

  @Test
  fun stopsTheReplyAtTheTokenLimit() {
    val (reply, streamed) = generate(maxOutputTokens = 3)

    assertEquals("abc", reply)
    assertEquals(listOf("a", "b", "c"), streamed)
    assertEquals(1, executor.interrupts)
  }

  @Test
  fun withoutALimitTheWholeReplyIsReturned() {
    val (reply, _) = generate(maxOutputTokens = null)

    assertEquals("abcde", reply)
    assertEquals(0, executor.interrupts)
  }

  @Test
  fun offersThePromptsSkillsThroughTheLoadSkillTool() {
    val skills = listOf(Skill("blackout", "Power outage", "Switch off appliances."))
    val prompt = LlmPrompt("system", emptyList(), "question", skills = skills)

    runBlocking { runtime.generate(prompt, onText = {}) }

    assertTrue(executor.configs.single().tools.single() is LoadSkillTool)
  }

  @Test
  fun aPromptWithoutSkillsOffersNoTools() {
    generate(maxOutputTokens = null)

    assertEquals(emptyList<Any>(), executor.configs.single().tools)
  }
}

/**
 * Streams [pieces]; after [interrupt] it sends one more piece, as LiteRT-LM may, then stops.
 */
private class FakeExecutor(private val pieces: List<String>) : AgentRuntimeExecutor {
  var interrupts = 0
  val configs = mutableListOf<AgentRuntimeConfig>()

  override fun executeStream(context: AgentExecutionContext, request: AgentRequest): Flow<AgentEvent> =
    flow {
      for (piece in pieces) {
        emit(AgentEvent.StreamToken(piece))
        if (interrupts > 0) {
          emit(AgentEvent.StreamToken("late"))
          emit(AgentEvent.LoopCancelled)
          return@flow
        }
      }
      emit(AgentEvent.LoopTerminated(pieces.joinToString("")))
    }

  override fun interrupt() {
    interrupts++
  }

  override suspend fun resetSession(config: AgentRuntimeConfig) {
    configs += config
  }

  override suspend fun initialize(
    context: Context,
    config: AgentRuntimeConfig,
    onDone: (errorMsg: String) -> Unit,
  ) {}

  override suspend fun execute(context: AgentExecutionContext, request: AgentRequest) =
    AgentResponse(output = "")

  override fun cleanUp(onDone: () -> Unit) {}
}
