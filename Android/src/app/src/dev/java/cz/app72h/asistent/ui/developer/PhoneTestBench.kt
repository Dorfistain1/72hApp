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

package cz.app72h.asistent.ui.developer

import android.content.Context
import cz.app72h.asistent.agent.AgentRuntimeExecutor
import cz.app72h.asistent.core.AnswerEngine
import cz.app72h.asistent.core.Assistant
import cz.app72h.asistent.core.CardSearchAssistant
import cz.app72h.asistent.core.KnowledgeBase
import cz.app72h.asistent.core.Need
import cz.app72h.asistent.core.SkillAssistant
import cz.app72h.asistent.core.TestBench
import cz.app72h.asistent.core.TestConfiguration
import cz.app72h.asistent.data.Accelerator
import cz.app72h.asistent.data.CardSearchRepository
import cz.app72h.asistent.data.Model
import cz.app72h.asistent.data.Task
import cz.app72h.asistent.runtime.AgentExecutorLlmRuntime
import cz.app72h.asistent.ui.modelmanager.ModelManagerViewModel
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.first

/** The conversation the test answers run in, apart from the chat's own. */
private const val TEST_SESSION_ID = "test-run"

/**
 * The phone's side of a Test Run: loads each configuration's model on its Accelerator, alone, so
 * two models never fill the memory, and answers with the configuration's engine over the Knowledge
 * Base on the phone, as the chat does.
 */
class PhoneTestBench(
  private val context: Context,
  private val task: Task,
  private val modelManagerViewModel: ModelManagerViewModel,
  private val executor: AgentRuntimeExecutor,
  private val cardSearchRepository: CardSearchRepository,
  /** The Knowledge Base the card search is made for. */
  private val knowledgeBase: KnowledgeBase,
  /** [knowledgeBase] with the app's own wording for App Texts it lacks, as the Assistant gets it. */
  private val answerKnowledgeBase: KnowledgeBase,
) : TestBench {
  /** The model of the configuration being run; its embedding model matches the Needs. */
  private var model: Model? = null

  override suspend fun assistant(configuration: TestConfiguration): Assistant {
    val model =
      task.models.firstOrNull { it.name == configuration.model }
        ?: error("The app has no model \"${configuration.model}\"")
    this.model = model
    for (other in task.models) if (other !== model) unload(other)
    modelManagerViewModel.testAccelerator = Accelerator.fromLabel(configuration.accelerator)
    load(model)
    val llm = AgentExecutorLlmRuntime(executor, model, task.id, TEST_SESSION_ID)
    return when (configuration.engine) {
      AnswerEngine.CARD_SEARCH ->
        CardSearchAssistant(
          knowledgeBase = answerKnowledgeBase,
          llm = llm,
          search =
            cardSearchRepository.awaitCardSearch(model)
              ?: error("Card search is not ready: the embedding model of ${model.name} is missing"),
        )
      AnswerEngine.SKILLS -> SkillAssistant(knowledgeBase = answerKnowledgeBase, llm = llm)
    }
  }

  override suspend fun matchNeeds(profile: String, needs: List<Need>): Set<String>? =
    cardSearchRepository.matchNeeds(model, needs, profile)

  /** Loads [model] anew, so it runs on the Accelerator just set. */
  private suspend fun load(model: Model) {
    // A load under way would be skipped without a word; wait for it first.
    model.initStatusFlow.first { it !is Model.InitializationStatus.Initializing }
    val loaded = CompletableDeferred<Unit>()
    modelManagerViewModel.initializeModel(
      context = context,
      task = task,
      model = model,
      force = true,
      onDone = { loaded.complete(Unit) },
      onError = { loaded.completeExceptionally(IllegalStateException("Loading ${model.name} failed: $it")) },
    )
    loaded.await()
    check(model.initStatusFlow.value is Model.InitializationStatus.Initialized) {
      "Loading ${model.name} failed"
    }
  }

  private suspend fun unload(model: Model) {
    val unloaded = CompletableDeferred<Unit>()
    modelManagerViewModel.cleanupModel(context, task, model, onDone = { unloaded.complete(Unit) })
    unloaded.await()
  }

  /** Unloads every model, so the chat loads its own again, on the Citizen's Accelerator. */
  suspend fun release() {
    modelManagerViewModel.testAccelerator = null
    for (model in task.models) unload(model)
  }
}
