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

import android.os.Debug
import android.os.SystemClock
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.EmbeddingEngine
import com.google.ai.edge.litertlm.EmbeddingEngineConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.InputData
import cz.app72h.asistent.core.CardSearch
import cz.app72h.asistent.core.CardVersion
import cz.app72h.asistent.core.KnowledgeCard
import cz.app72h.asistent.core.SnapshotResult
import cz.app72h.asistent.core.loadSnapshot
import cz.app72h.asistent.data.BUNDLED_SNAPSHOT_ASSET
import java.io.File
import java.util.Locale
import org.json.JSONObject
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The embedding card-search trial of issue #20 (ADR-0004): keyword search vs Granite Embedding on
 * the question set, with timings and memory on the phone.
 *
 * Not a regression test; it measures and writes a report. Push the model first:
 * `adb push granite-embedding-311m-r2_wi8fc.litertlm /data/local/tmp/`. Install the app and
 * test APKs with `adb install -r` and run
 * `adb shell am instrument -w -e class cz.app72h.asistent.trial.EmbeddingSearchTrial
 * cz.app72h.asistent.test/androidx.test.runner.AndroidJUnitRunner`; not `connectedAndroidTest`,
 * which uninstalls the app afterwards and so deletes the downloaded chat models. The report is
 * written to `/sdcard/Android/data/cz.app72h.asistent/files/embedding-trial.txt`. The chat model
 * part needs Gemma-4-E2B downloaded in the app.
 */
@RunWith(AndroidJUnit4::class)
class EmbeddingSearchTrial {
  private class Question(val question: String, val expectedCard: String?, val kinds: List<String>)

  private class Scored(val question: Question, val keywordTop: String?, val scores: Map<String, Float>) {
    val bestCard = scores.maxBy { it.value }.key
    val bestScore = scores.getValue(bestCard)

    val margin = bestScore - scores.filterKeys { it != bestCard }.values.average().toFloat()

    fun embeddingTop(threshold: Float) = bestCard.takeIf { bestScore >= threshold }
  }

  private val instrumentation = InstrumentationRegistry.getInstrumentation()
  private val appContext = instrumentation.targetContext
  private val report = StringBuilder()

  private fun line(text: String = "") {
    Log.i(TAG, text)
    report.append(text).append('\n')
  }

  @Test
  fun keywordSearchVsEmbeddings() {
    val modelFile = File(EMBEDDING_MODEL_PATH)
    assumeTrue("Push the embedding model to $EMBEDDING_MODEL_PATH", modelFile.canRead())

    val knowledgeBase =
      (loadSnapshot(appContext.assets.open(BUNDLED_SNAPSHOT_ASSET).bufferedReader().readText())
          as SnapshotResult.Loaded)
        .knowledgeBase
    val questions = loadQuestions()
    val keywordSearch = CardSearch(knowledgeBase)

    line("# Embedding card-search trial")
    line("model: ${modelFile.name} (${modelFile.length() / MB} MB), CPU")
    line("cards: ${knowledgeBase.cards.size}, questions: ${questions.size}")
    line("memory before: ${memory()}")

    val (engine, initMs) = timed {
      EmbeddingEngine(EmbeddingEngineConfig(modelPath = modelFile.path, backend = Backend.CPU()))
        .also { it.initialize() }
    }
    line("embedding engine init: $initMs ms")
    line("memory with embedding model: ${memory()}")

    try {
      // The first call is slower; keep it out of the timings.
      engine.embed("warm-up")
      // Each language version of a card is embedded; a card scores as its closest version.
      val cardVersionTimes = mutableListOf<Long>()
      val fullTextVectors: Map<KnowledgeCard, List<FloatArray>> =
        knowledgeBase.cards.associateWith { card ->
          card.versions.values.map { version ->
            val (vector, ms) = timed { engine.embed(fullText(version)) }
            cardVersionTimes += ms
            vector
          }
        }
      val versionsPerCard = cardVersionTimes.size.toDouble() / knowledgeBase.cards.size
      val msPerVersion = cardVersionTimes.average()
      line(
        "card version embedding: median ${cardVersionTimes.median()} ms, mean ${msPerVersion.f0()} ms, " +
          "max ${cardVersionTimes.max()} ms (${cardVersionTimes.size} versions)"
      )
      line(
        "projected for $PROJECTED_CARDS cards with ${versionsPerCard.f0()} versions each: " +
          "${(PROJECTED_CARDS * versionsPerCard * msPerVersion / 1000).f0()} s"
      )

      val questionTimes = mutableListOf<Long>()
      val questionVectors =
        questions.map { question ->
          val (vector, ms) = timed { engine.embed(question.question) }
          questionTimes += ms
          vector
        }
      line(
        "question embedding: median ${questionTimes.median()} ms, max ${questionTimes.max()} ms " +
          "(first ${questionTimes.first()} ms)"
      )
      val norms = (fullTextVectors.values.flatten() + questionVectors).map { norm(it) }
      line("vector norms: ${norms.min().f()}..${norms.max().f()} (1 means cosine = dot product)")
      line("memory after embedding: ${memory()}")

      fun score(cardVectors: Map<KnowledgeCard, List<FloatArray>>) =
        questions.zip(questionVectors) { question, vector ->
          Scored(
            question = question,
            keywordTop = keywordSearch.search(question.question).firstOrNull()?.card?.id,
            scores =
              cardVectors.entries.associate { (card, vectors) ->
                card.id to vectors.maxOf { dot(it, vector) }
              },
          )
        }

      reportAccuracy("full text: title, keywords and body", score(fullTextVectors), details = true)
      // Other ways to cut a card into embedded texts, to see what separates on-topic from off-topic.
      val variants: Map<String, (CardVersion) -> List<String>> =
        mapOf(
          "without the shared sample-card note" to { v -> listOf(fullText(v.withoutNote())) },
          "title and keywords only" to { v -> listOf("${v.title}\n${v.keywords.joinToString(", ")}") },
          "one text per body section, with title and keywords" to { v ->
            v.withoutNote().body.split(SECTION).filter { it.isNotBlank() }.map { section ->
              fullText(v.copy(body = section.trim()))
            }
          },
        )
      val variantVectors =
        variants.mapValues { (_, texts) ->
          knowledgeBase.cards.associateWith { card ->
            card.versions.values.flatMap(texts).map { engine.embed(it) }
          }
        }
      for ((name, vectors) in variantVectors) reportAccuracy(name, score(vectors), details = false)

      val anchorVectors = OFF_TOPIC_ANCHORS.map { engine.embed(it) }
      reportRelevance("full text", questions, questionVectors, fullTextVectors, anchorVectors)
      reportRelevance(
        "one text per body section",
        questions,
        questionVectors,
        variantVectors.getValue("one text per body section, with title and keywords"),
        anchorVectors,
      )

      reportWithChatModel(engine)
    } finally {
      engine.close()
    }

    val out = File(appContext.getExternalFilesDir(null), REPORT_FILE)
    out.writeText(report.toString())
    Log.i(TAG, "Report written to $out")
  }

  /**
   * Ways to decide that no card fits a question, beyond one absolute threshold. Each method gives
   * a question its closest card and a relevance value; the card counts when the value reaches a
   * cut-off, fit on these same questions. "Separation" is the lowest value of a right card minus
   * the highest value of a no-card question, divided by the distance between their medians:
   * above 0 the two groups do not overlap.
   */
  private fun reportRelevance(
    name: String,
    questions: List<Question>,
    questionVectors: List<FloatArray>,
    cardVectors: Map<KnowledgeCard, List<FloatArray>>,
    anchorVectors: List<FloatArray>,
  ) {
    class Pick(val card: String, val value: Float)

    fun closest(question: FloatArray, cards: Map<KnowledgeCard, List<FloatArray>>): Pair<String, Float> =
      cards.entries
        .map { (card, vectors) -> card.id to vectors.maxOf { dot(it, question) } }
        .maxBy { it.second }

    fun centered(center: FloatArray): (FloatArray) -> FloatArray = { v ->
      normalized(FloatArray(v.size) { v[it] - center[it] })
    }

    fun centeredMethod(center: FloatArray): (Int) -> Pick {
      val shift = centered(center)
      val cards = cardVectors.mapValues { (_, vectors) -> vectors.map(shift) }
      return { i -> closest(shift(questionVectors[i]), cards).let { Pick(it.first, it.second) } }
    }

    val methods: Map<String, (Int) -> Pick> =
      mapOf(
        "absolute score" to { i ->
          closest(questionVectors[i], cardVectors).let { Pick(it.first, it.second) }
        },
        "centered on the mean card" to centeredMethod(mean(cardVectors.values.flatten())),
        "centered on the mean off-topic anchor" to centeredMethod(mean(anchorVectors)),
        "best card minus closest off-topic anchor" to { i ->
          val (card, score) = closest(questionVectors[i], cardVectors)
          Pick(card, score - anchorVectors.maxOf { dot(it, questionVectors[i]) })
        },
      )

    line()
    line("## Relevance methods, card text: $name (${anchorVectors.size} off-topic anchors)")
    line("| method | right card picked | best cut-off: accuracy | separation | without follow-ups |")
    line("|---|---|---|---|---|")
    val misses = mutableListOf<String>()
    for ((method, pick) in methods) {
      val picks = questions.indices.map(pick)
      val onTopic = questions.indices.filter { questions[it].expectedCard != null }
      val noCard = questions.indices.filter { questions[it].expectedCard == null }
      val cutOffs = picks.map { it.value }.sorted().zipWithNext { a, b -> (a + b) / 2 }
      fun accuracy(cutOff: Float) =
        questions.indices.count { i ->
          picks[i].card.takeIf { picks[i].value >= cutOff } == questions[i].expectedCard
        }
      val best = cutOffs.maxBy(::accuracy)
      fun separation(noCardIndices: List<Int>): String {
        val right = onTopic.filter { picks[it].card == questions[it].expectedCard }.map { picks[it].value }
        val none = noCardIndices.map { picks[it].value }
        return ((right.min() - none.max()) / (right.median() - none.median())).f()
      }
      line(
        "| $method | ${onTopic.count { picks[it].card == questions[it].expectedCard }}/${onTopic.size} " +
          "| ${accuracy(best)}/${questions.size} at ${best.f()} | ${separation(noCard)} " +
          "| ${separation(noCard.filter { "follow-up" !in questions[it].kinds })} |"
      )
      misses += questions.indices
        .filter { i -> picks[i].card.takeIf { picks[i].value >= best } != questions[i].expectedCard }
        .joinToString("; ", prefix = "$method: ") { i ->
          "${questions[i].question} -> ${picks[i].card.short()} (${picks[i].value.f()})"
        }
    }
    line()
    line("Wrong at the best cut-off:")
    misses.forEach { line("- $it") }
  }

  private fun reportAccuracy(name: String, scored: List<Scored>, details: Boolean) {
    val onTopic = scored.filter { it.question.expectedCard != null }
    val noCard = scored.filter { it.question.expectedCard == null }
    // A threshold separating the two groups: every value with the best accuracy, take the middle.
    val thresholds = (20..95).map { it / 100f }
    val accuracyAt = thresholds.associateWith { t ->
      scored.count { it.embeddingTop(t) == it.question.expectedCard }
    }
    val bestAccuracy = accuracyAt.values.max()
    val bestThresholds = thresholds.filter { accuracyAt.getValue(it) == bestAccuracy }
    val threshold = bestThresholds[bestThresholds.size / 2]

    line()
    line("## Card text: $name")
    line("Top-1 accuracy on all ${scored.size} questions; a card for a no-card question counts as wrong.")
    line("keyword search: ${scored.count { it.keywordTop == it.question.expectedCard }}/${scored.size}")
    line(
      "embeddings, threshold $threshold: $bestAccuracy/${scored.size} " +
        "(same accuracy for thresholds ${bestThresholds.first()}..${bestThresholds.last()}; " +
        "fit on these same questions)"
    )
    line(
      "embeddings, closest card only (no threshold), on-topic questions: " +
        "${onTopic.count { it.bestCard == it.question.expectedCard }}/${onTopic.size}; " +
        "keyword search on the same: ${onTopic.count { it.keywordTop == it.question.expectedCard }}/${onTopic.size}"
    )
    for (kind in scored.flatMap { it.question.kinds }.distinct()) {
      val group = scored.filter { kind in it.question.kinds }
      line(
        "  $kind: keyword ${group.count { it.keywordTop == it.question.expectedCard }}/${group.size}, " +
          "embeddings ${group.count { it.embeddingTop(threshold) == it.question.expectedCard }}/${group.size}"
      )
    }

    val correctScores = onTopic.map { it.scores.getValue(it.question.expectedCard!!) }.sorted()
    val bestWrongOnTopic = onTopic.map { s -> s.scores.filterKeys { it != s.question.expectedCard }.values.max() }
    val noCardScores = noCard.map { it.bestScore }.sorted()
    line()
    line("### Similarity scores")
    line("correct card (on-topic): min ${correctScores.first().f()}, median ${correctScores.median().f()}, max ${correctScores.last().f()}")
    line("best other card (on-topic): median ${bestWrongOnTopic.sorted().median().f()}, max ${bestWrongOnTopic.max().f()}")
    line("best card (off-topic and follow-ups): min ${noCardScores.first().f()}, median ${noCardScores.median().f()}, max ${noCardScores.last().f()}")
    // Relative: how far the best card stands out from the others, instead of its absolute score.
    val margins = (1..20).map { it / 100f }
    val marginAccuracy = margins.associateWith { m ->
      scored.count { (it.bestCard.takeIf { _ -> it.margin >= m }) == it.question.expectedCard }
    }
    val bestMarginAccuracy = marginAccuracy.values.max()
    val bestMargins = margins.filter { marginAccuracy.getValue(it) == bestMarginAccuracy }
    line(
      "best card minus the mean of the others, threshold ${bestMargins[bestMargins.size / 2].f()}: " +
        "$bestMarginAccuracy/${scored.size}; margins on-topic min ${onTopic.minOf { it.margin }.f()}, " +
        "no-card max ${noCard.maxOf { it.margin }.f()}"
    )
    if (!details) return
    line()
    line("| question | expected | keyword | embeddings (score) | expected score |")
    line("|---|---|---|---|---|")
    for (s in scored) {
      val expected = s.question.expectedCard
      line(
        "| ${s.question.question} | ${expected.short()} | ${s.keywordTop.short()} | " +
          "${s.bestCard.short()} (${s.bestScore.f()}) | ${expected?.let { s.scores.getValue(it).f() } ?: "-"} |"
      )
    }
  }

  /** Peak memory and question time with the chat model loaded too, as in the app. */
  private fun reportWithChatModel(embedding: EmbeddingEngine) {
    val gemma =
      appContext.getExternalFilesDir(null)
        ?.resolve("Gemma_4_E2B_it")
        ?.walk()
        ?.firstOrNull { it.name == "gemma-4-E2B-it.litertlm" }
    line()
    line("## With the chat model")
    if (gemma == null) {
      line("Gemma-4-E2B not downloaded in the app; skipped.")
      return
    }
    val (engine, initMs) = timed {
      Engine(
          EngineConfig(modelPath = gemma.path, backend = Backend.CPU(), maxNumTokens = GEMMA_MAX_TOKENS)
        )
        .also { it.initialize() }
    }
    line("Gemma-4-E2B CPU init: $initMs ms")
    try {
      engine.createConversation(ConversationConfig()).use { conversation ->
        val (reply, ms) = timed {
          conversation.sendMessage("Co mám dělat při výpadku proudu? Odpověz jednou větou.").toString()
        }
        line("Gemma reply ($ms ms): ${reply.trim()}")
      }
      val (_, questionMs) = timed { embedding.embed("Nemáme co pít") }
      line("question embedding with both loaded: $questionMs ms")
      line("memory with embedding and chat model: ${memory()}")
    } finally {
      engine.close()
    }
  }

  private fun loadQuestions(): List<Question> {
    val json =
      instrumentation.context.assets.open(QUESTIONS_ASSET).bufferedReader().readText()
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

  private fun EmbeddingEngine.embed(text: String): FloatArray =
    computeEmbedding(listOf(InputData.Text(text))).embedding

  /** Process memory: resident now, resident peak, and proportional set size, in MB. */
  private fun memory(): String {
    val status = File("/proc/self/status").readLines()
    fun kb(key: String) =
      status.first { it.startsWith("$key:") }.filter { it.isDigit() }.toLong()
    return "RSS ${kb("VmRSS") / 1024} MB, peak RSS ${kb("VmHWM") / 1024} MB, " +
      "PSS ${Debug.getPss() / 1024} MB"
  }

  private companion object {
    const val TAG = "EmbeddingTrial"
    const val EMBEDDING_MODEL_PATH = "/data/local/tmp/granite-embedding-311m-r2_wi8fc.litertlm"
    const val QUESTIONS_ASSET = "card-search-questions.json"
    const val REPORT_FILE = "embedding-trial.txt"
    const val MB = 1024 * 1024
    const val PROJECTED_CARDS = 300
    /** As the app runs Gemma-4-E2B (model_allowlist.json), so the KV cache is the same size. */
    const val GEMMA_MAX_TOKENS = 4000

    /**
     * Questions no crisis card answers, as a reference for "off-topic". None repeats a topic of the
     * question set's off-topic questions (bread, cake, football, France, poem, fire).
     */
    val OFF_TOPIC_ANCHORS =
      listOf(
        "Jaké bude zítra počasí?", "What's the weather like tomorrow?",
        "Doporuč mi nějaký dobrý film", "Recommend me a good movie",
        "Kolik je hodin?", "What time is it?",
        "Jak se máš?", "How are you?",
        "Přelož mi tuhle větu do angličtiny", "Translate this sentence into Czech",
        "Jak funguje fotosyntéza?", "How does photosynthesis work?",
        "Kdo je nejlepší hokejista?", "Who is the best tennis player?",
        "Řekni mi vtip", "Tell me a joke",
        "Jak se naučit programovat?", "How do I learn to code?",
        "Kde koupím levné boty?", "Where can I buy cheap shoes?",
      )
  }
}

private inline fun <T> timed(block: () -> T): Pair<T, Long> {
  val start = SystemClock.elapsedRealtime()
  val result = block()
  return result to SystemClock.elapsedRealtime() - start
}

/** Cosine similarity; the model's vectors are already L2-normalized. */
private fun dot(a: FloatArray, b: FloatArray): Float = a.indices.sumOf { (a[it] * b[it]).toDouble() }.toFloat()

private fun norm(v: FloatArray): Float = kotlin.math.sqrt(dot(v, v))

private fun normalized(v: FloatArray): FloatArray = norm(v).let { n -> FloatArray(v.size) { v[it] / n } }

private fun mean(vectors: List<FloatArray>): FloatArray =
  FloatArray(vectors.first().size) { i -> vectors.sumOf { it[i].toDouble() }.toFloat() / vectors.size }

private fun <T : Comparable<T>> List<T>.median(): T = sorted()[size / 2]

private fun Float.f() = "%.3f".format(Locale.ROOT, this)

private fun Double.f0() = "%.0f".format(Locale.ROOT, this)

/** The text of a card version as the engine would embed it. */
private fun fullText(version: CardVersion) =
  "${version.title}\n${version.keywords.joinToString(", ")}\n\n${version.body}"

/** Without the "> Sample card for testing the app" note every sample card starts with. */
private fun CardVersion.withoutNote() =
  copy(body = body.lines().filterNot { it.startsWith(">") }.joinToString("\n").trim())

private val SECTION = Regex("(?m)^## ")

private fun String?.short() = this?.removePrefix("sample-") ?: "none"
