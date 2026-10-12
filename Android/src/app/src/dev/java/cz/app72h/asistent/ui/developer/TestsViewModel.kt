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
import android.os.Build
import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import cz.app72h.asistent.BuildConfig
import cz.app72h.asistent.agent.AgentRuntimeExecutor
import cz.app72h.asistent.agent.AiChatExecutor
import cz.app72h.asistent.core.AnswerEngine
import cz.app72h.asistent.core.SignedOutException
import cz.app72h.asistent.core.TestConfiguration
import cz.app72h.asistent.core.TestRunInfo
import cz.app72h.asistent.core.TestRunProgress
import cz.app72h.asistent.core.TestRunner
import cz.app72h.asistent.core.TestSet
import cz.app72h.asistent.core.testEngines
import cz.app72h.asistent.data.Accelerator
import cz.app72h.asistent.data.CardSearchRepository
import cz.app72h.asistent.data.KnowledgeBaseRepository
import cz.app72h.asistent.data.Model
import cz.app72h.asistent.data.StudioRepository
import cz.app72h.asistent.data.Task
import cz.app72h.asistent.ui.modelmanager.ModelManagerViewModel
import dagger.hilt.android.lifecycle.HiltViewModel
import java.util.UUID
import javax.inject.Inject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private const val TAG = "AGTestsViewModel"

/** The Accelerators a Test Run can choose between. */
private val TEST_ACCELERATORS = listOf(Accelerator.CPU, Accelerator.GPU)

/** What the Author chose to run a Test Set under; every combination the models support is run. */
data class TestChoices(
  val models: Set<String> = emptySet(),
  val engines: Set<AnswerEngine> = setOf(AnswerEngine.CARD_SEARCH),
  val accelerators: Set<String> = setOf(Accelerator.CPU.label),
  val guesses: Set<Boolean> = setOf(false),
)

sealed interface TestRunState {
  data object Idle : TestRunState

  data class Running(
    /** What the run is doing: loading a model or asking a Test Case. */
    val progress: TestRunProgress? = null,
    /** The last upload failed and is being tried again; null once the run goes on. */
    val uploadFailed: TestRunProgress.UploadFailed? = null,
  ) : TestRunState

  data class Finished(val answers: Int) : TestRunState

  data class Cancelled(val answers: Int) : TestRunState

  data class Failed(val message: String, val answers: Int) : TestRunState
}

data class TestsUiState(
  /** Null while not loaded yet. */
  val testSets: List<TestSet>? = null,
  val loading: Boolean = false,
  /** Why the Test Sets could not be loaded. */
  val loadError: String? = null,
  val chosenSet: TestSet? = null,
  val choices: TestChoices = TestChoices(),
  val run: TestRunState = TestRunState.Idle,
)

/**
 * The developer screen's Tests (ADR-0006): lists the Studio's Test Sets, runs one under the chosen
 * configurations and uploads every answer. A run keeps going while the chat screen is open.
 */
@HiltViewModel
class TestsViewModel
@Inject
constructor(
  private val studioRepository: StudioRepository,
  private val knowledgeBaseRepository: KnowledgeBaseRepository,
  private val cardSearchRepository: CardSearchRepository,
  @AiChatExecutor private val executor: AgentRuntimeExecutor,
) : ViewModel() {
  private val _uiState = MutableStateFlow(TestsUiState())
  val uiState: StateFlow<TestsUiState> = _uiState.asStateFlow()

  private var job: Job? = null

  /** Reads the Studio's Test Sets. */
  fun loadTestSets() {
    val tests = studioRepository.tests ?: return
    _uiState.update { it.copy(loading = true, loadError = null) }
    viewModelScope.launch(Dispatchers.IO) {
      try {
        val sets = tests.testSets()
        _uiState.update { state ->
          state.copy(
            testSets = sets,
            loading = false,
            chosenSet = sets.firstOrNull { it.id == state.chosenSet?.id },
          )
        }
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        Log.e(TAG, "Loading the Test Sets failed", e)
        studioRepository.refreshAccount()
        _uiState.update { it.copy(loading = false, loadError = e.message ?: e.javaClass.simpleName) }
      }
    }
  }

  fun chooseSet(set: TestSet) {
    _uiState.update { it.copy(chosenSet = set) }
  }

  fun updateChoices(change: (TestChoices) -> TestChoices) {
    _uiState.update { it.copy(choices = change(it.choices)) }
  }

  /** Starts with the chat's model chosen, if no model is chosen yet. */
  fun chooseModelIfNone(model: Model) {
    _uiState.update {
      if (it.choices.models.isNotEmpty()) it
      else it.copy(choices = it.choices.copy(models = setOf(model.name)))
    }
  }

  /** The configurations [choices] make with [models]: those of their combinations the models support. */
  fun configurations(models: List<Model>, choices: TestChoices = uiState.value.choices): List<TestConfiguration> =
    models
      .filter { it.name in choices.models }
      .flatMap { model ->
        val engines = testEngines(model.tier).filter { it in choices.engines }
        val accelerators =
          TEST_ACCELERATORS.filter { it in model.backendSpec.accelerators && it.label in choices.accelerators }
        engines.flatMap { engine ->
          accelerators.flatMap { accelerator ->
            choices.guesses.sorted().map { guesses ->
              TestConfiguration(model.name, engine, accelerator.label, allowGuesses = guesses)
            }
          }
        }
      }

  val isRunning: Boolean
    get() = job?.isActive == true

  /** Runs the chosen Test Set under [configurations]. */
  fun start(
    context: Context,
    task: Task,
    modelManagerViewModel: ModelManagerViewModel,
    configurations: List<TestConfiguration>,
  ) {
    val tests = studioRepository.tests ?: return
    val set = uiState.value.chosenSet ?: return
    if (isRunning || configurations.isEmpty()) return
    var answers = 0
    _uiState.update { it.copy(run = TestRunState.Running()) }
    modelManagerViewModel.setTestRunning(true)
    val searched = knowledgeBaseRepository.knowledgeBase
    val answerKnowledgeBase = knowledgeBaseRepository.answerKnowledgeBase(searched)
    val bench =
      PhoneTestBench(
        context = context.applicationContext,
        task = task,
        modelManagerViewModel = modelManagerViewModel,
        executor = executor,
        cardSearchRepository = cardSearchRepository,
        knowledgeBase = searched,
        answerKnowledgeBase = answerKnowledgeBase,
      )
    job =
      viewModelScope.launch(Dispatchers.IO) {
        try {
          val cases = tests.testCases(set.id)
          if (cases.isEmpty()) error("This Test Set has no Test Cases")
          val personas = tests.personas()
          val run =
            TestRunInfo(
              id = UUID.randomUUID().toString(),
              testSetId = set.id,
              testSetName = set.name,
              configurations = configurations,
              cases = cases.size,
              knowledgeBaseHash = searched.hash,
              releaseNumber = searched.releaseNumber,
              appVersion = BuildConfig.VERSION_NAME,
              phone = "${Build.MANUFACTURER} ${Build.MODEL}",
            )
          TestRunner(
              knowledgeBase = answerKnowledgeBase,
              bench = bench,
              results = tests,
              pause = { delay(it) },
              checkCancelled = { currentCoroutineContext().ensureActive() },
            )
            .run(run, cases, personas) { progress ->
              if (progress is TestRunProgress.Answering) answers = progress.done
              if (progress is TestRunProgress.Finished) answers = progress.answers
              _uiState.update { state ->
                val running = state.run as? TestRunState.Running ?: TestRunState.Running()
                val next =
                  if (progress is TestRunProgress.UploadFailed) running.copy(uploadFailed = progress)
                  else TestRunState.Running(progress)
                state.copy(run = next)
              }
            }
          _uiState.update { it.copy(run = TestRunState.Finished(answers)) }
        } catch (e: CancellationException) {
          _uiState.update { it.copy(run = TestRunState.Cancelled(answers)) }
          throw e
        } catch (e: Exception) {
          Log.e(TAG, "The Test Run failed", e)
          if (e is SignedOutException) studioRepository.refreshAccount()
          _uiState.update {
            it.copy(run = TestRunState.Failed(e.message ?: e.javaClass.simpleName, answers))
          }
        } finally {
          withContext(NonCancellable) {
            runCatching { bench.release() }.onFailure { Log.e(TAG, "Unloading the models failed", it) }
            modelManagerViewModel.setTestRunning(false)
          }
        }
      }
  }

  /** Stops the run; the answers uploaded so far stay in the Studio. */
  fun cancel() {
    job?.cancel()
    // Generation runs in LiteRT-LM, outside the coroutine: stop it too.
    executor.interrupt()
  }

  /** Back to choosing, after a run ended. */
  fun dismissResult() {
    if (!isRunning) _uiState.update { it.copy(run = TestRunState.Idle) }
  }
}
