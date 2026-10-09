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

package cz.app72h.asistent.trial

import android.os.SystemClock
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import cz.app72h.asistent.core.AnswerSettings
import cz.app72h.asistent.core.CardSearch
import cz.app72h.asistent.core.CardSearchAssistant
import cz.app72h.asistent.core.FileEmbeddingStore
import cz.app72h.asistent.core.InMemoryEmbeddingStore
import cz.app72h.asistent.core.KnowledgeBase
import cz.app72h.asistent.core.LlmPrompt
import cz.app72h.asistent.core.LlmRuntime
import cz.app72h.asistent.core.Skill
import cz.app72h.asistent.core.SnapshotResult
import cz.app72h.asistent.core.loadSnapshot
import cz.app72h.asistent.data.SAMPLE_KNOWLEDGE_BASE
import cz.app72h.asistent.data.EMBEDDING_MODEL_FILE
import cz.app72h.asistent.runtime.LiteRtTextEmbedder
import java.io.File
import java.util.Locale
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Card search by embeddings (issue #21, ADR-0004) on the phone, with the real Granite Embedding
 * model: top-1 accuracy on the question set of #20, the time to prepare the card embeddings, the
 * time a question's search adds to an answer, and whole answers with Gemma-4-E2B.
 *
 * Not a regression test; it measures and writes a report. It uses the embedding model downloaded
 * with a chat model in the app, or else `/data/local/tmp/granite-embedding-311m-r2_wi8fc.litertlm`
 * (`adb push` it there). Install the app and test APKs with `adb install -r` and run
 * `adb shell am instrument -w -e class cz.app72h.asistent.trial.CardSearchTrial
 * cz.app72h.asistent.test/androidx.test.runner.AndroidJUnitRunner`; not `connectedAndroidTest`,
 * which uninstalls the app afterwards and so deletes the downloaded chat models. The report is
 * written to `/sdcard/Android/data/cz.app72h.asistent/files/card-search-trial.txt`. The answer
 * part needs Gemma-4-E2B downloaded in the app. These are the `prod` build's ids; for `dev`
 * (`:app:assembleDevDebugAndroidTest`) both ids end in `.dev` (`cz.app72h.asistent.dev.test`).
 */
@RunWith(AndroidJUnit4::class)
class CardSearchTrial {
  private class Question(val question: String, val expectedCard: String?, val kinds: List<String>)

  private val instrumentation = InstrumentationRegistry.getInstrumentation()
  private val appContext = instrumentation.targetContext
  private val report = StringBuilder()

  private fun line(text: String = "") {
    Log.i(TAG, text)
    report.append(text).append('\n')
  }

  @Test
  fun cardSearchOnThePhone(): Unit = runBlocking {
    val modelFile =
      appContext.getExternalFilesDir(null)?.walk()?.firstOrNull { it.name == EMBEDDING_MODEL_FILE }
        ?: File("/data/local/tmp/$EMBEDDING_MODEL_FILE")
    assumeTrue("No embedding model at $modelFile", modelFile.canRead())

    val knowledgeBase =
      (loadSnapshot(appContext.assets.open(SAMPLE_KNOWLEDGE_BASE.snapshot).bufferedReader().readText())
          as SnapshotResult.Loaded)
        .knowledgeBase
    val questions = loadQuestions()

    line("# Card search trial (#21)")
    line("model: $modelFile (${modelFile.length() / MB} MB), CPU")
    line("cards: ${knowledgeBase.cards.size}, questions: ${questions.size}")

    val (embedder, loadMs) = timed { LiteRtTextEmbedder.load(modelFile) }
    line("embedding model load: $loadMs ms")
    embedder.use {
      embedder.embed("warm-up")
      var texts = 0
      val (_, firstMs) = timed {
        CardSearch.prepare(knowledgeBase, embedder, InMemoryEmbeddingStore()) { _, total ->
          texts = total
        }
      }
      line("prepare, nothing stored (first launch): $firstMs ms for $texts texts")
      val storeFile = File(appContext.cacheDir, "card-search-trial.bin").apply { delete() }
      CardSearch.prepare(knowledgeBase, embedder, FileEmbeddingStore(storeFile))
      val (search, cachedMs) = timed {
        CardSearch.prepare(knowledgeBase, embedder, FileEmbeddingStore(storeFile))
      }
      line("prepare, all stored (later launches): $cachedMs ms")
      storeFile.delete()

      reportAccuracy(search, questions)
      reportKeywordScores(knowledgeBase, embedder, questions)
      reportExtraQuestions(knowledgeBase, embedder)
      reportAnswers(knowledgeBase, search)
    }

    val out = File(appContext.getExternalFilesDir(null), REPORT_FILE)
    out.writeText(report.toString())
    Log.i(TAG, "Report written to $out")
  }

  /** Top-1 accuracy: the first card found, or none, against the expected card. */
  private suspend fun reportAccuracy(search: CardSearch, questions: List<Question>) {
    val times = mutableListOf<Long>()
    val results =
      questions.map { question ->
        val (found, ms) = timed { search.search(question.question) }
        times += ms
        question to found
      }
    val right = results.filter { (q, found) -> found.firstOrNull()?.card?.id == q.expectedCard }
    line()
    line("## Top-1 accuracy")
    line("all: ${right.size}/${questions.size}")
    for (kind in questions.flatMap { it.kinds }.distinct()) {
      val group = results.filter { kind in it.first.kinds }
      line("  $kind: ${group.count { it in right }}/${group.size}")
    }
    line("search time per question: median ${times.median()} ms, max ${times.max()} ms")
    line()
    line("| question | expected | found (score) | right |")
    line("|---|---|---|---|")
    for ((question, found) in results) {
      val top = found.firstOrNull()
      line(
        "| ${question.question} | ${question.expectedCard.short()} | " +
          "${top?.card?.id.short()}${top?.let { " (${"%.3f".format(Locale.ROOT, it.score)})" } ?: ""} | " +
          "${if (question to found in right) "yes" else "**no**"} |"
      )
    }
  }

  /**
   * Each question's closest keyword alone, as if no section were relevant, to choose the keyword
   * cut-off: the right card's keyword score for on-topic questions, the highest one for the rest.
   */
  private suspend fun reportKeywordScores(
    knowledgeBase: KnowledgeBase,
    embedder: LiteRtTextEmbedder,
    questions: List<Question>,
  ) {
    val keywordsOnly =
      CardSearch.prepare(
        knowledgeBase,
        embedder,
        InMemoryEmbeddingStore(),
        minRelevance = Double.POSITIVE_INFINITY,
        minKeywordScore = -1.0,
      )
    line()
    line("## Keyword scores (sections left out)")
    for ((group, inGroup) in
      listOf(
        "expect a card" to questions.filter { it.expectedCard != null },
        "expect none" to questions.filter { it.expectedCard == null },
      )) {
      line("### $group")
      val rows =
        inGroup.map { q ->
          val found = keywordsOnly.search(q.question)
          val score =
            if (q.expectedCard != null) found.firstOrNull { it.card.id == q.expectedCard }?.score
            else found.firstOrNull()?.score
          Triple(q, found.firstOrNull()?.card?.id, score ?: 0.0)
        }
      for ((q, top, score) in rows.sortedBy { it.third }) {
        line("- ${score.f()} ${q.question} (top: ${top.short()})")
      }
    }
  }

  /**
   * Every card's score and relevance for the questions passed as `-e questions "a|b"`, to see why
   * a question asked in the app found what it found.
   */
  private suspend fun reportExtraQuestions(knowledgeBase: KnowledgeBase, embedder: LiteRtTextEmbedder) {
    val extra = InstrumentationRegistry.getArguments().getString("questions") ?: return
    val all = CardSearch.prepare(knowledgeBase, embedder, InMemoryEmbeddingStore(), minRelevance = -1.0)
    line()
    line("## Extra questions: score / relevance per card")
    for (question in extra.split('|')) {
      val scored = all.search(question)
      line(
        "- $question: " +
          scored.joinToString { "${it.card.id.short()} ${it.score.f()} / ${it.relevance.f()}" }
      )
    }
  }

  /** Whole answers through [CardSearchAssistant] with Gemma-4-E2B, as the app runs it. */
  private suspend fun reportAnswers(knowledgeBase: KnowledgeBase, search: CardSearch) {
    val gemma =
      appContext.getExternalFilesDir(null)?.walk()?.firstOrNull {
        it.name == "gemma-4-E2B-it.litertlm"
      }
    line()
    line("## Answers with Gemma-4-E2B (CPU)")
    if (gemma == null) {
      line("Gemma-4-E2B not downloaded in the app; skipped.")
      return
    }
    val (engine, initMs) = timed {
      Engine(EngineConfig(modelPath = gemma.path, backend = Backend.CPU(), maxNumTokens = GEMMA_MAX_TOKENS))
        .also { it.initialize() }
    }
    line("Gemma init: $initMs ms")
    try {
      val assistant = CardSearchAssistant(knowledgeBase, EngineLlm(engine), search)
      for (question in ANSWER_QUESTIONS) {
        val (answer, ms) = timed {
          assistant.answer(question, emptyList(), AnswerSettings(citizenLanguage = "cs"))
        }
        line(
          "- $question → ${answer.sourceCards.map { it.id.short() }} in $ms ms: " +
            answer.text.trim().replace('\n', ' ').take(160)
        )
      }
    } finally {
      engine.close()
    }
  }

  /** Gemma through a fresh conversation per prompt, like the app; history is not needed here. */
  private class EngineLlm(private val engine: Engine) : LlmRuntime {
    override suspend fun generate(
      prompt: LlmPrompt,
      onSkillLoaded: (Skill) -> Unit,
      onText: (String) -> Unit,
    ): String =
      engine
        .createConversation(
          ConversationConfig(systemInstruction = Contents.of(prompt.systemInstruction))
        )
        .use { it.sendMessage(prompt.message).toString() }
        .also(onText)
  }

  private fun loadQuestions(): List<Question> {
    val json = instrumentation.context.assets.open(QUESTIONS_ASSET).bufferedReader().readText()
    val array = JSONObject(json).getJSONArray("questions")
    return (0 until array.length()).map { i ->
      val entry = array.getJSONObject(i)
      val kinds = entry.getJSONArray("kinds")
      Question(
        question = entry.getString("question"),
        expectedCard = if (entry.isNull("expectedCard")) null else entry.getString("expectedCard"),
        kinds = (0 until kinds.length()).map { kinds.getString(it) },
      )
    }
  }

  private companion object {
    const val TAG = "CardSearchTrial"
    const val QUESTIONS_ASSET = "card-search-questions.json"
    const val REPORT_FILE = "card-search-trial.txt"
    const val MB = 1024 * 1024
    /** As the app runs Gemma-4-E2B (model_allowlist.json), so the KV cache is the same size. */
    const val GEMMA_MAX_TOKENS = 4000
    val ANSWER_QUESTIONS =
      listOf("Nejde proud, co mám dělat?", "Nemáme co pít", "Jak upéct chleba?")
  }
}

private inline fun <T> timed(block: () -> T): Pair<T, Long> {
  val start = SystemClock.elapsedRealtime()
  val result = block()
  return result to SystemClock.elapsedRealtime() - start
}

private fun <T : Comparable<T>> List<T>.median(): T = sorted()[size / 2]

private fun Double.f() = "%.3f".format(Locale.ROOT, this)

private fun String?.short() = this?.removePrefix("sample-") ?: "none"
