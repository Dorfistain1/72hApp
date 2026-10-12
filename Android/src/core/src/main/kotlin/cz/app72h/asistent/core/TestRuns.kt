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

import kotlin.coroutines.cancellation.CancellationException

// Test Runs (ADR-0006): the `dev` app asks every Test Case of a Test Set under one or more
// configurations and uploads each answer as soon as it is done.

/** A named group of Test Cases, as the Studio keeps it. */
data class TestSet(val id: String, val name: String)

/** One question to the Assistant, and what a good answer does; written in the Studio. */
data class TestCase(
  val id: String,
  val question: String,
  val language: Language,
  /** The id of the Persona the question is asked as; null for no Citizen Profile. */
  val persona: String?,
  /** Ids of the Knowledge Cards the answer should be based on; none when it does not matter. */
  val expectedCards: List<String>,
  val mustSay: List<String>,
  val mustNotSay: List<String>,
)

/** A made-up Citizen Profile a Test Case is asked as. */
data class Persona(val id: String, val name: String, val profile: String)

/** What a Test Set is run under: model, engine, Accelerator and Guesses. */
data class TestConfiguration(
  /** The model's name, as the app lists it. */
  val model: String,
  val engine: AnswerEngine,
  /** "CPU" or "GPU". */
  val accelerator: String,
  val allowGuesses: Boolean,
)

/**
 * The engines a model can be tested with: card search with any model, Skills only with a model of
 * the Skills [Tier], the one that calls functions.
 */
fun testEngines(tier: Tier?): List<AnswerEngine> =
  if (tier == Tier.SKILLS) listOf(AnswerEngine.CARD_SEARCH, AnswerEngine.SKILLS)
  else listOf(AnswerEngine.CARD_SEARCH)

/** One Test Run and the exact state it ran against; every answer of it records the same. */
data class TestRunInfo(
  /** Chosen by the phone, so recording the run again after a lost reply does not double it. */
  val id: String,
  val testSetId: String,
  val testSetName: String,
  val configurations: List<TestConfiguration>,
  /** How many Test Cases the Test Set had. */
  val cases: Int,
  val knowledgeBaseHash: String,
  /** Null for a Draft. */
  val releaseNumber: Int?,
  val appVersion: String,
  /** The phone's maker and model, e.g. "samsung SM-A556B". */
  val phone: String,
)

/** One answer of a Test Run, as it is uploaded. */
data class UploadedAnswer(
  /** Unique in the run: the configuration's place in the run and the Test Case's id. */
  val id: String,
  /** As it was asked, so a Test Case changed later does not change what the answer is rated against. */
  val testCase: TestCase,
  /** Its place in the Test Set. */
  val order: Int,
  val configuration: TestConfiguration,
  /** Empty when the Assistant failed; see [error]. */
  val text: String,
  val sourceCardIds: List<String>,
  val isGuess: Boolean,
  /** The Assistant said it has no information (the App Text, in the question's language). */
  val isNoInformation: Boolean,
  /** Whether every expected card was among the sources; null when the Test Case expects none. */
  val expectedCardsFound: Boolean?,
  /** From asking to the first piece of text; null when no text came. */
  val firstWordMs: Long?,
  /** From asking to the whole answer, or to the failure. */
  val totalMs: Long,
  /** The Needs matched for the Test Case's Persona, whose texts the Assistant got. */
  val needIds: List<String>,
  /** Why the Assistant gave no answer; null when it gave one. */
  val error: String?,
)

/** What the phone provides to a Test Run: the Assistant and the matching of Needs. */
interface TestBench {
  /**
   * The Assistant of [configuration]'s engine, its model loaded on its Accelerator. Called once
   * per configuration, before its first question.
   */
  suspend fun assistant(configuration: TestConfiguration): Assistant

  /** The ids of the [needs] that [profile] matches, as for a Citizen; null when nothing can be matched. */
  suspend fun matchNeeds(profile: String, needs: List<Need>): Set<String>?
}

/** Where a Test Run's answers go: the Studio. Each call blocks and throws when it fails. */
interface TestResults {
  /** Records [run]; recording it again changes nothing. */
  fun startRun(run: TestRunInfo)

  /** Uploads [answer] of [run]; uploading it again changes nothing. */
  fun upload(run: TestRunInfo, answer: UploadedAnswer)
}

sealed interface TestRunProgress {
  /** The model of the configuration is being loaded. */
  data class Preparing(val configuration: TestConfiguration) : TestRunProgress

  /** [done] of [total] answers are uploaded; [testCase] is being asked. */
  data class Answering(
    val done: Int,
    val total: Int,
    val testCase: TestCase,
    val configuration: TestConfiguration,
  ) : TestRunProgress

  /** An upload failed; it is tried again after a pause. [message] says why, for the team. */
  data class UploadFailed(val message: String, val attempt: Int) : TestRunProgress

  /** Every answer is uploaded. */
  data class Finished(val answers: Int) : TestRunProgress
}

/**
 * Runs a Test Set: every Test Case under every configuration, each in a fresh conversation, in its
 * language, as its Persona with the Needs matched for it. Each answer is uploaded before the next
 * question, and an upload that fails is tried again until it succeeds, so a crash loses at most the
 * answer being written. Cancelling the coroutine stops the run.
 */
class TestRunner(
  private val knowledgeBase: KnowledgeBase,
  private val bench: TestBench,
  private val results: TestResults,
  private val clock: () -> Long = System::currentTimeMillis,
  /** Waits that long, in milliseconds, before an upload is tried again. */
  private val pause: suspend (Long) -> Unit,
  /**
   * Throws when the run was cancelled. Checked before each upload, so an answer cut short by the
   * cancel is never uploaded as if it were whole.
   */
  private val checkCancelled: suspend () -> Unit = {},
) {
  suspend fun run(
    run: TestRunInfo,
    cases: List<TestCase>,
    personas: List<Persona>,
    onProgress: (TestRunProgress) -> Unit = {},
  ) {
    require(run.configurations.isNotEmpty()) { "A Test Run needs at least one configuration" }
    retrying(onProgress) { results.startRun(run) }
    val profiles = Profiles(personas)
    val total = run.configurations.size * cases.size
    var done = 0
    run.configurations.forEachIndexed { index, configuration ->
      onProgress(TestRunProgress.Preparing(configuration))
      val assistant = bench.assistant(configuration)
      cases.forEachIndexed { order, testCase ->
        onProgress(TestRunProgress.Answering(done, total, testCase, configuration))
        val answer = ask(assistant, testCase, order, "$index-${testCase.id}", configuration, profiles)
        checkCancelled()
        retrying(onProgress) { results.upload(run, answer) }
        done++
      }
    }
    onProgress(TestRunProgress.Finished(done))
  }

  private suspend fun ask(
    assistant: Assistant,
    testCase: TestCase,
    order: Int,
    id: String,
    configuration: TestConfiguration,
    profiles: Profiles,
  ): UploadedAnswer {
    val profile = profiles.of(testCase.persona)
    val settings =
      AnswerSettings(
        citizenLanguage = testCase.language,
        allowGuesses = configuration.allowGuesses,
        citizenProfile = profile,
      )
    val start = clock()
    var firstWord: Long? = null
    val result = runCatchingNotCancelled {
      assistant.answer(testCase.question, conversation = emptyList(), settings = settings) { piece ->
        if (firstWord == null && piece.isNotEmpty()) firstWord = clock()
      }
    }
    val totalMs = clock() - start
    val answer = result.getOrNull()
    val sources = answer?.sourceCards.orEmpty().map { it.id }
    return UploadedAnswer(
      id = id,
      testCase = testCase,
      order = order,
      configuration = configuration,
      text = answer?.text.orEmpty(),
      sourceCardIds = sources,
      isGuess = answer?.isGuess ?: false,
      isNoInformation = answer != null && isNoInformation(answer, testCase.language),
      expectedCardsFound = testCase.expectedCards.takeIf { it.isNotEmpty() }?.let { sources.containsAll(it) },
      firstWordMs = firstWord?.let { it - start },
      totalMs = totalMs,
      needIds = profile.promptNeedIds.sorted(),
      error = result.exceptionOrNull()?.let { (it.message ?: it.javaClass.simpleName).take(ERROR_MAX_LENGTH) },
    )
  }

  private fun isNoInformation(answer: Answer, language: Language): Boolean {
    val noInformation =
      knowledgeBase.appText(NO_INFORMATION_TEXT_KEY, language)?.value ?: DEFAULT_NO_INFORMATION_TEXT
    return answer.sourceCards.isEmpty() && !answer.isGuess && sameSentence(answer.text, noInformation)
  }

  /** The Citizen Profile of each Persona, its Needs matched once for the whole run. */
  private inner class Profiles(personas: List<Persona>) {
    private val byId = personas.associateBy { it.id }
    private val matched = HashMap<String, CitizenProfile>()

    suspend fun of(personaId: String?): CitizenProfile {
      // A Persona deleted since the Test Case was written: asked with no Citizen Profile.
      val persona = personaId?.let(byId::get) ?: return CitizenProfile()
      matched[persona.id]?.let { return it }
      val needs = bench.matchNeeds(persona.profile, knowledgeBase.needs).orEmpty()
      return CitizenProfile(enabled = true)
        .edited(persona.profile)
        .copy(needIds = needs)
        .also { matched[persona.id] = it }
    }
  }

  /**
   * Runs [action] until it succeeds, pausing longer after each failure, up to [MAX_RETRY_PAUSE_MS].
   * A failure that trying again cannot fix (signed out, refused by the Studio) ends the run.
   */
  private suspend fun retrying(onProgress: (TestRunProgress) -> Unit, action: () -> Unit) {
    var attempt = 0
    while (true) {
      val failure = runCatchingNotCancelled(action).exceptionOrNull() ?: return
      if (failure is SignedOutException || (failure is StudioException && !failure.retryable)) throw failure
      attempt++
      onProgress(TestRunProgress.UploadFailed(uploadFailure(failure), attempt))
      pause(minOf(FIRST_RETRY_PAUSE_MS shl minOf(attempt - 1, 15), MAX_RETRY_PAUSE_MS))
    }
  }
}

/** Why an upload failed: what the Studio said, else that it could not be reached. */
private fun uploadFailure(failure: Throwable): String =
  (failure as? StudioException)?.message ?: "The Studio cannot be reached"

/** Like [runCatching], but a cancelled coroutine stays cancelled. */
private inline fun <T> runCatchingNotCancelled(block: () -> T): Result<T> =
  try {
    Result.success(block())
  } catch (e: CancellationException) {
    throw e
  } catch (e: Exception) {
    Result.failure(e)
  }

private const val FIRST_RETRY_PAUSE_MS = 1_000L
private const val MAX_RETRY_PAUSE_MS = 30_000L

/** The longest error the Studio keeps for an answer. */
const val ERROR_MAX_LENGTH = 2_000
