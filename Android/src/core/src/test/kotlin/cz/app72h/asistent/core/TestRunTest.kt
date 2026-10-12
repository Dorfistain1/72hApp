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

import java.io.IOException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class TestRunTest {
  private val knowledgeBase =
    testKnowledgeBase()
      .copy(
        needs =
          listOf(
            Need("mobility", mapOf("en" to "Limited mobility"), mapOf("en" to "I use a wheelchair")),
            Need("children", mapOf("en" to "Small children"), mapOf("en" to "I have a baby")),
          )
      )

  private val gemmaCpu = TestConfiguration("Gemma", AnswerEngine.SKILLS, "CPU", allowGuesses = false)
  private val qwenGpu = TestConfiguration("Qwen", AnswerEngine.CARD_SEARCH, "GPU", allowGuesses = true)

  private val senior = Persona("senior", "Senior", "I am 80 and use a wheelchair.")

  private fun case(
    id: String,
    question: String = "What now?",
    language: Language = "en",
    persona: String? = null,
    expectedCards: List<String> = emptyList(),
  ) = TestCase(id, question, language, persona, expectedCards, mustSay = listOf("Stay calm"), mustNotSay = emptyList())

  private val run =
    TestRunInfo(
      id = "run-1",
      testSetId = "set-1",
      testSetName = "Blackout",
      configurations = listOf(gemmaCpu),
      cases = 1,
      knowledgeBaseHash = knowledgeBase.hash,
      releaseNumber = null,
      appVersion = "1.0.21-dev",
      phone = "samsung SM-A556B",
    )

  /** Answers every question with [answer], recording what it was asked. */
  private inner class FakeBench(
    private val answer: (String, AnswerSettings) -> Answer = { _, _ -> blackoutAnswer() },
    private val matched: Set<String>? = setOf("mobility"),
  ) : TestBench {
    val prepared = mutableListOf<TestConfiguration>()
    val asked = mutableListOf<Pair<String, AnswerSettings>>()
    val conversations = mutableListOf<List<Turn>>()
    val matchedProfiles = mutableListOf<String>()

    override suspend fun assistant(configuration: TestConfiguration): Assistant {
      prepared += configuration
      return object : Assistant {
        override suspend fun answer(
          question: String,
          conversation: List<Turn>,
          settings: AnswerSettings,
          onText: (String) -> Unit,
        ): Answer {
          asked += question to settings
          conversations += conversation
          now += 300
          val reply = answer(question, settings)
          onText(reply.text)
          now += 700
          return reply
        }
      }
    }

    override suspend fun matchNeeds(profile: String, needs: List<Need>): Set<String>? {
      matchedProfiles += profile
      return matched
    }
  }

  private fun blackoutAnswer() =
    Answer("Use a torch.", listOf(knowledgeBase.cards.first { it.id == "blackout" }), emptyList(), isGuess = false)

  /** Keeps every answer uploaded; fails the first [failures] uploads. */
  private class FakeResults(private var failures: Int = 0) : TestResults {
    val runs = mutableListOf<TestRunInfo>()
    val answers = mutableListOf<Pair<String, UploadedAnswer>>()
    var attempts = 0

    override fun startRun(run: TestRunInfo) {
      runs += run
    }

    override fun upload(run: TestRunInfo, answer: UploadedAnswer) {
      attempts++
      if (failures > 0) {
        failures--
        throw IOException("offline")
      }
      answers += run.id to answer
    }
  }

  private var now = 0L
  private val pauses = mutableListOf<Long>()
  private val progress = mutableListOf<TestRunProgress>()

  private fun runner(bench: TestBench, results: TestResults) =
    TestRunner(knowledgeBase, bench, results, clock = { now }, pause = { pauses += it })

  private fun TestRunner.runAll(info: TestRunInfo, cases: List<TestCase>, personas: List<Persona> = listOf(senior)) =
    runSuspend { run(info, cases, personas, onProgress = { progress += it }) }

  @Test
  fun everyTestCaseIsAskedUnderEveryConfigurationInAFreshConversation() {
    val bench = FakeBench()
    val results = FakeResults()

    runner(bench, results)
      .runAll(run.copy(configurations = listOf(gemmaCpu, qwenGpu), cases = 2), listOf(case("a", "Q1"), case("b", "Q2")))

    assertEquals(listOf(gemmaCpu, qwenGpu), bench.prepared)
    assertEquals(listOf("Q1", "Q2", "Q1", "Q2"), bench.asked.map { it.first })
    assertTrue(bench.conversations.all { it.isEmpty() })
    assertEquals(listOf(false, false, true, true), bench.asked.map { it.second.allowGuesses })
    assertEquals(
      listOf("a" to gemmaCpu, "b" to gemmaCpu, "a" to qwenGpu, "b" to qwenGpu),
      results.answers.map { it.second.testCase.id to it.second.configuration },
    )
  }

  @Test
  fun theRunIsRecordedBeforeItsFirstAnswer() {
    val results = FakeResults()

    runner(FakeBench(), results).runAll(run, listOf(case("a")))

    assertEquals(listOf(run), results.runs)
    assertTrue(results.answers.all { it.first == "run-1" })
  }

  @Test
  fun aTestCaseIsAskedInItsLanguage() {
    val bench = FakeBench()

    runner(bench, FakeResults()).runAll(run, listOf(case("a", language = "cs")))

    assertEquals("cs", bench.asked.single().second.citizenLanguage)
  }

  @Test
  fun aPersonaIsTheCitizenProfileWithTheNeedsMatchedForIt() {
    val bench = FakeBench(matched = setOf("mobility"))
    val results = FakeResults()

    runner(bench, results).runAll(run, listOf(case("a", persona = "senior")))

    val profile = bench.asked.single().second.citizenProfile
    assertEquals("I am 80 and use a wheelchair.", profile.promptText)
    assertEquals(setOf("mobility"), profile.promptNeedIds)
    assertEquals(listOf("mobility"), results.answers.single().second.needIds)
  }

  @Test
  fun aPersonaIsMatchedOnceForTheWholeRun() {
    val bench = FakeBench()

    runner(bench, FakeResults())
      .runAll(
        run.copy(configurations = listOf(gemmaCpu, qwenGpu)),
        listOf(case("a", persona = "senior"), case("b", persona = "senior")),
      )

    assertEquals(listOf(senior.profile), bench.matchedProfiles)
  }

  @Test
  fun withoutAPersonaTheQuestionIsAskedWithNoCitizenProfile() {
    val bench = FakeBench()
    val results = FakeResults()

    runner(bench, results).runAll(run, listOf(case("a")))

    val profile = bench.asked.single().second.citizenProfile
    assertNull(profile.promptText)
    assertTrue(profile.promptNeedIds.isEmpty())
    assertTrue(bench.matchedProfiles.isEmpty())
    assertTrue(results.answers.single().second.needIds.isEmpty())
  }

  @Test
  fun aPersonaNoLongerThereIsAskedWithNoCitizenProfile() {
    val bench = FakeBench()

    runner(bench, FakeResults()).runAll(run, listOf(case("a", persona = "gone")))

    assertNull(bench.asked.single().second.citizenProfile.promptText)
  }

  @Test
  fun withoutAnEmbeddingModelAPersonaGetsNoNeeds() {
    val bench = FakeBench(matched = null)

    runner(bench, FakeResults()).runAll(run, listOf(case("a", persona = "senior")))

    val profile = bench.asked.single().second.citizenProfile
    assertEquals(senior.profile, profile.promptText)
    assertTrue(profile.promptNeedIds.isEmpty())
  }

  @Test
  fun theAnswerIsUploadedWithItsSourcesAndTimes() {
    val results = FakeResults()

    runner(FakeBench(), results).runAll(run, listOf(case("a", expectedCards = listOf("blackout"))))

    val answer = results.answers.single().second
    assertEquals("Use a torch.", answer.text)
    assertEquals(listOf("blackout"), answer.sourceCardIds)
    assertFalse(answer.isGuess)
    assertFalse(answer.isNoInformation)
    assertEquals(true, answer.expectedCardsFound)
    assertEquals(300L, answer.firstWordMs)
    assertEquals(1000L, answer.totalMs)
    assertNull(answer.error)
  }

  @Test
  fun expectedCardsAreFoundOnlyWhenEveryOneIsASource() {
    val results = FakeResults()

    runner(FakeBench(), results)
      .runAll(
        run.copy(cases = 3),
        listOf(
          case("a", expectedCards = listOf("blackout", "water")),
          case("b", expectedCards = listOf("water")),
          case("c"),
        ),
      )

    assertEquals(listOf(false, false, null), results.answers.map { it.second.expectedCardsFound })
  }

  @Test
  fun aGuessIsMarkedAsOne() {
    val results = FakeResults()
    val bench = FakeBench(answer = { _, _ -> Answer("Bake it.", emptyList(), emptyList(), isGuess = true) })

    runner(bench, results).runAll(run, listOf(case("a", expectedCards = listOf("blackout"))))

    val answer = results.answers.single().second
    assertTrue(answer.isGuess)
    assertFalse(answer.isNoInformation)
    assertEquals(false, answer.expectedCardsFound)
  }

  @Test
  fun theNoInformationTextInTheQuestionsLanguageIsMarkedAsNoInformation() {
    val results = FakeResults()
    val bench =
      FakeBench(answer = { _, _ -> Answer("K tomu nemám informace.", emptyList(), emptyList(), isGuess = false) })

    runner(bench, results).runAll(run, listOf(case("a", language = "cs")))

    assertTrue(results.answers.single().second.isNoInformation)
  }

  @Test
  fun anAnswerThatFailsIsUploadedWithItsErrorAndTheRunGoesOn() {
    val results = FakeResults()
    val bench =
      FakeBench(answer = { question, _ -> if (question == "Q1") throw IllegalStateException("model crashed") else blackoutAnswer() })

    runner(bench, results).runAll(run.copy(cases = 2), listOf(case("a", "Q1"), case("b", "Q2")))

    val (failed, answered) = results.answers.map { it.second }
    assertEquals("model crashed", failed.error)
    assertEquals("", failed.text)
    assertNull(failed.firstWordMs)
    assertNull(answered.error)
  }

  @Test
  fun anUploadThatFailsIsRetriedUntilItSucceeds() {
    val results = FakeResults(failures = 3)

    runner(FakeBench(), results).runAll(run, listOf(case("a")))

    assertEquals(4, results.attempts)
    assertEquals(1, results.answers.size)
    assertEquals(listOf(1_000L, 2_000L, 4_000L), pauses)
    assertTrue(progress.any { it is TestRunProgress.UploadFailed && it.message == "The Studio cannot be reached" })
  }

  @Test
  fun retriesWaitAtMostHalfAMinute() {
    val results = FakeResults(failures = 8)

    runner(FakeBench(), results).runAll(run, listOf(case("a")))

    assertEquals(30_000L, pauses.last())
  }

  @Test
  fun aRunThatCannotBeRecordedIsRetriedToo() {
    var failures = 2
    val results =
      object : TestResults {
        val answers = mutableListOf<UploadedAnswer>()

        override fun startRun(run: TestRunInfo) {
          if (failures-- > 0) throw IOException("offline")
        }

        override fun upload(run: TestRunInfo, answer: UploadedAnswer) {
          answers += answer
        }
      }

    runner(FakeBench(), results).runAll(run, listOf(case("a")))

    assertEquals(1, results.answers.size)
    assertEquals(2, pauses.size)
  }

  /** Fails every upload with [failure]. */
  private class FailingResults(private val failure: Exception) : TestResults {
    var attempts = 0

    override fun startRun(run: TestRunInfo) {}

    override fun upload(run: TestRunInfo, answer: UploadedAnswer) {
      attempts++
      throw failure
    }
  }

  @Test
  fun aSignInTheStudioNoLongerAcceptsEndsTheRun() {
    val results = FailingResults(SignedOutException())

    try {
      runner(FakeBench(), results).runAll(run, listOf(case("a")))
      fail("expected the run to end")
    } catch (e: SignedOutException) {
      // Expected.
    }
    assertEquals(1, results.attempts)
    assertTrue(pauses.isEmpty())
  }

  @Test
  fun aRefusalEndsTheRunButATimeoutIsTriedAgain() {
    val refused = FailingResults(StudioException("The Studio refused: no", retryable = false))
    try {
      runner(FakeBench(), refused).runAll(run, listOf(case("a")))
      fail("expected the run to end")
    } catch (e: StudioException) {
      assertEquals("The Studio refused: no", e.message)
    }
    assertEquals(1, refused.attempts)

    var failures = 2
    val slow =
      object : TestResults {
        val answers = mutableListOf<UploadedAnswer>()

        override fun startRun(run: TestRunInfo) {}

        override fun upload(run: TestRunInfo, answer: UploadedAnswer) {
          if (failures-- > 0) throw StudioException("The Studio refused: busy", retryable = true)
          answers += answer
        }
      }
    runner(FakeBench(), slow).runAll(run, listOf(case("a")))
    assertEquals(1, slow.answers.size)
    assertTrue(progress.any { it is TestRunProgress.UploadFailed && it.message == "The Studio refused: busy" })
  }

  @Test
  fun aCancelDuringAnAnswerUploadsNothingOfIt() {
    val results = FakeResults()
    val cancelling =
      TestRunner(
        knowledgeBase,
        FakeBench(),
        results,
        clock = { now },
        pause = {},
        checkCancelled = { throw kotlin.coroutines.cancellation.CancellationException("cancelled") },
      )

    try {
      runSuspend { cancelling.run(run, listOf(case("a")), emptyList()) }
      fail("expected the run to be cancelled")
    } catch (e: kotlin.coroutines.cancellation.CancellationException) {
      // Expected.
    }
    assertTrue(results.answers.isEmpty())
  }

  @Test
  fun eachAnswerIsUploadedBeforeTheNextQuestionIsAsked() {
    val events = mutableListOf<String>()
    val bench = FakeBench(answer = { q, _ -> events += "ask $q"; blackoutAnswer() })
    val results =
      object : TestResults {
        override fun startRun(run: TestRunInfo) {}

        override fun upload(run: TestRunInfo, answer: UploadedAnswer) {
          events += "upload ${answer.testCase.question}"
        }
      }

    runner(bench, results).runAll(run.copy(cases = 2), listOf(case("a", "Q1"), case("b", "Q2")))

    assertEquals(listOf("ask Q1", "upload Q1", "ask Q2", "upload Q2"), events)
  }

  @Test
  fun progressCountsTheAnswersOfAllConfigurations() {
    runner(FakeBench(), FakeResults())
      .runAll(run.copy(configurations = listOf(gemmaCpu, qwenGpu), cases = 2), listOf(case("a"), case("b")))

    assertEquals(
      listOf(0, 1, 2, 3),
      progress.filterIsInstance<TestRunProgress.Answering>().map { it.done },
    )
    assertTrue(progress.filterIsInstance<TestRunProgress.Answering>().all { it.total == 4 })
    assertEquals(TestRunProgress.Finished(4), progress.last())
  }

  @Test
  fun eachAnswerHasItsOwnIdInTheRun() {
    val results = FakeResults()

    runner(FakeBench(), results)
      .runAll(run.copy(configurations = listOf(gemmaCpu, qwenGpu), cases = 2), listOf(case("a"), case("b")))

    assertEquals(listOf("0-a", "0-b", "1-a", "1-b"), results.answers.map { it.second.id })
  }

  @Test
  fun aRunWithNoConfigurationIsRefused() {
    try {
      runner(FakeBench(), FakeResults()).runAll(run.copy(configurations = emptyList()), listOf(case("a")))
      fail("expected a refusal")
    } catch (e: IllegalArgumentException) {
      // Expected.
    }
  }

  @Test
  fun everyModelIsTestedWithCardSearchAndOnlyASkillsTierModelWithSkills() {
    assertEquals(listOf(AnswerEngine.CARD_SEARCH, AnswerEngine.SKILLS), testEngines(Tier.SKILLS))
    assertEquals(listOf(AnswerEngine.CARD_SEARCH), testEngines(Tier.CARD_SEARCH))
    assertEquals(listOf(AnswerEngine.CARD_SEARCH), testEngines(null))
  }
}
