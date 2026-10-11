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

import java.time.LocalDate
import java.time.format.DateTimeParseException
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.descriptors.StructureKind
import kotlinx.serialization.encoding.CompositeDecoder
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull

/** The snapshot format version this app understands. See `contract/snapshot.md`. */
const val SNAPSHOT_FORMAT_VERSION = 2

sealed interface SnapshotResult {
  data class Loaded(val knowledgeBase: KnowledgeBase) : SnapshotResult

  /** Each error names where in the snapshot it is, e.g. `cards[2].images[0]: ...`. */
  data class Rejected(val errors: List<String>) : SnapshotResult
}

/** Parses and validates a Knowledge Base snapshot. Never throws on bad input. */
fun loadSnapshot(json: String): SnapshotResult {
  val root =
    try {
      Json.parseToJsonElement(json) as? JsonObject
        ?: return rejected("snapshot: must be a JSON object")
    } catch (e: SerializationException) {
      return rejected("snapshot: not valid JSON (${e.message})")
    }

  // Check the version before decoding, because another format may have another shape.
  val formatVersion = (root["formatVersion"] as? JsonPrimitive)?.intOrNull
  if (formatVersion != SNAPSHOT_FORMAT_VERSION) {
    return rejected(
      "formatVersion: expected $SNAPSHOT_FORMAT_VERSION, found ${root["formatVersion"] ?: "nothing"}"
    )
  }

  // Unknown fields are errors too: a misspelt optional field would otherwise vanish silently.
  val shapeErrors = mutableListOf<String>()
  checkShape(root, SnapshotJson.serializer().descriptor, path = "", shapeErrors)
  if (shapeErrors.isNotEmpty()) return SnapshotResult.Rejected(shapeErrors)

  // The shape is right, so decoding cannot fail.
  val snapshot = Json.decodeFromJsonElement(SnapshotJson.serializer(), root)

  val errors = validate(snapshot)
  return if (errors.isEmpty()) SnapshotResult.Loaded(snapshot.toKnowledgeBase())
  else SnapshotResult.Rejected(errors)
}

/** Like [loadSnapshot], but a [flavour] that may not read a Draft rejects one. */
fun loadSnapshot(json: String, flavour: Flavour): SnapshotResult {
  val result = loadSnapshot(json)
  return if (
    result is SnapshotResult.Loaded &&
      result.knowledgeBase.kind == SnapshotKind.DRAFT &&
      !flavour.mayReadDraft
  )
    rejected("kind: a Draft is only for the dev build")
  else result
}

private fun rejected(error: String) = SnapshotResult.Rejected(listOf(error))

/**
 * Walks [element] alongside the wire format's [descriptor] and reports unknown fields and values
 * of the wrong type, each with its path. Missing fields are left to [validate].
 */
private fun checkShape(
  element: JsonElement,
  descriptor: SerialDescriptor,
  path: String,
  out: MutableList<String>,
) {
  fun child(key: String) = if (path.isEmpty()) key else "$path.$key"
  fun wrongType(expected: String) = out.add("$path: must be $expected")
  if (element is JsonNull) {
    if (!descriptor.isNullable) wrongType("present, not null")
    return
  }
  when (descriptor.kind) {
    StructureKind.CLASS ->
      if (element !is JsonObject) wrongType("an object")
      else
        element.forEach { (key, value) ->
          val index = descriptor.getElementIndex(key)
          if (index == CompositeDecoder.UNKNOWN_NAME) out.add("${child(key)}: unknown field")
          else checkShape(value, descriptor.getElementDescriptor(index), child(key), out)
        }
    StructureKind.LIST ->
      if (element !is JsonArray) wrongType("a list")
      else
        element.forEachIndexed { i, value ->
          checkShape(value, descriptor.getElementDescriptor(0), "$path[$i]", out)
        }
    StructureKind.MAP ->
      if (element !is JsonObject) wrongType("an object")
      else
        element.forEach { (key, value) ->
          checkShape(value, descriptor.getElementDescriptor(1), child(key), out)
        }
    PrimitiveKind.STRING ->
      if (element !is JsonPrimitive || !element.isString) wrongType("a string")
    PrimitiveKind.BOOLEAN ->
      if (element !is JsonPrimitive || element.isString || element.booleanOrNull == null)
        wrongType("true or false")
    PrimitiveKind.INT ->
      if (element !is JsonPrimitive || element.isString || element.intOrNull == null)
        wrongType("a whole number")
    else -> error("Snapshot wire format uses an unsupported kind ${descriptor.kind}")
  }
}

private val HASH = Regex("sha256:[0-9a-f]{64}")
private val SHA256_HEX = Regex("[0-9a-f]{64}")
private val LANGUAGE_CODE = Regex("[a-z]{2,3}(-[A-Z]{2})?")
// Ids become file names and Skill names on the phone, so keep them simple.
private val ID = Regex("[a-z0-9]+(-[a-z0-9]+)*")
private val URL = Regex("https?://\\S+")
private val DATE = Regex("\\d{4}-\\d{2}-\\d{2}")

private fun validate(s: SnapshotJson): List<String> {
  val errors = mutableListOf<String>()
  fun error(path: String, problem: String) = errors.add("$path: $problem")

  val kind = s.kind
  if (kind == null) error("kind", "missing")
  else if (kind !in setOf(KIND_DRAFT, KIND_RELEASE))
    error("kind", "must be \"$KIND_DRAFT\" or \"$KIND_RELEASE\", found \"$kind\"")
  when {
    kind == KIND_RELEASE && s.releaseNumber == null -> error("releaseNumber", "missing for a Release")
    kind == KIND_RELEASE && s.releaseNumber!! < 0 -> error("releaseNumber", "must not be negative")
    kind == KIND_DRAFT && s.releaseNumber != null -> error("releaseNumber", "a Draft has no number")
  }

  if (s.hash == null) error("hash", "missing")
  else if (!HASH.matches(s.hash)) error("hash", "must be \"sha256:\" + 64 lowercase hex digits")

  val languages = s.languages
  if (languages == null) error("languages", "missing")
  else {
    if (languages.isEmpty()) error("languages", "must list at least one language")
    languages.forEachIndexed { i, language ->
      if (!LANGUAGE_CODE.matches(language))
        error("languages[$i]", "\"$language\" is not a language code like \"cs\" or \"en\"")
    }
    languages.duplicates().forEach { error("languages", "\"$it\" is listed twice") }
  }
  val known = languages.orEmpty().toSet()
  fun checkLanguages(path: String, versions: Map<Language, *>) {
    versions.keys
      .filter { it !in known }
      .forEach { error("$path.$it", "language \"$it\" is not in languages") }
  }
  fun checkNotBlank(path: String, text: String) {
    if (text.isBlank()) error(path, "must not be empty")
  }
  fun checkTexts(path: String, texts: Map<Language, String>) {
    checkLanguages(path, texts)
    texts.forEach { (language, text) -> checkNotBlank("$path.$language", text) }
  }

  if (s.fallbackLanguage == null) error("fallbackLanguage", "missing")
  else if (s.fallbackLanguage !in known)
    error("fallbackLanguage", "\"${s.fallbackLanguage}\" is not in languages")

  if (s.assistantInstructions == null) error("assistantInstructions", "missing")
  else {
    if (s.assistantInstructions.isEmpty())
      error("assistantInstructions", "must exist in at least one language")
    checkTexts("assistantInstructions", s.assistantInstructions)
  }

  if (s.appTexts == null) error("appTexts", "missing")
  else
    s.appTexts.forEach { (key, versions) ->
      if (key.isBlank()) error("appTexts", "a key must not be empty")
      if (versions.isEmpty()) error("appTexts.$key", "must exist in at least one language")
      checkTexts("appTexts.$key", versions)
    }

  val imageIds = mutableSetOf<String>()
  if (s.images == null) error("images", "missing")
  else
    s.images.forEachIndexed { i, image ->
      val path = "images[$i]"
      when {
        image.id == null -> error("$path.id", "missing")
        !ID.matches(image.id) -> error("$path.id", "\"${image.id}\" ${ID_RULE}")
        !imageIds.add(image.id) -> error("$path.id", "\"${image.id}\" is used by another image")
      }
      if (image.url == null) error("$path.url", "missing")
      else if (!URL.matches(image.url)) error("$path.url", "\"${image.url}\" is not an http(s) URL")
      if (image.sha256 == null) error("$path.sha256", "missing")
      else if (!SHA256_HEX.matches(image.sha256))
        error("$path.sha256", "must be 64 lowercase hex digits")
      if (image.description == null) error("$path.description", "missing")
      else checkTexts("$path.description", image.description)
    }

  val needIds = mutableSetOf<String>()
  if (s.needs == null) error("needs", "missing")
  else
    s.needs.forEachIndexed { i, need ->
      val path = "needs[$i]"
      when {
        need.id == null -> error("$path.id", "missing")
        !ID.matches(need.id) -> error("$path.id", "\"${need.id}\" $ID_RULE")
        !needIds.add(need.id) -> error("$path.id", "\"${need.id}\" is used by another Need")
      }
      if (need.name == null) error("$path.name", "missing")
      else {
        if (need.name.isEmpty()) error("$path.name", "must exist in at least one language")
        checkTexts("$path.name", need.name)
      }
      if (need.description == null) error("$path.description", "missing")
      else checkTexts("$path.description", need.description)
    }

  val cardIds = mutableSetOf<String>()
  if (s.cards == null) error("cards", "missing")
  else
    s.cards.forEachIndexed { i, card ->
      val path = "cards[$i]"
      when {
        card.id == null -> error("$path.id", "missing")
        !ID.matches(card.id) -> error("$path.id", "\"${card.id}\" $ID_RULE")
        !cardIds.add(card.id) -> error("$path.id", "\"${card.id}\" is used by another card")
      }
      if (card.folder == null) error("$path.folder", "missing")
      else card.folder.forEachIndexed { j, name -> checkNotBlank("$path.folder[$j]", name) }
      if (card.isTip == null) error("$path.isTip", "missing")
      if (card.images == null) error("$path.images", "missing")
      else {
        card.images.forEachIndexed { j, id ->
          if (id !in imageIds) error("$path.images[$j]", "no image with id \"$id\" in images")
        }
        card.images.duplicates().forEach { error("$path.images", "\"$it\" is attached twice") }
      }
      if (card.sources == null) error("$path.sources", "missing")
      else
        card.sources.forEachIndexed { j, source ->
          val sourcePath = "$path.sources[$j]"
          if (source.label == null) error("$sourcePath.label", "missing")
          else {
            if (source.label.isEmpty())
              error("$sourcePath.label", "must exist in at least one language")
            checkTexts("$sourcePath.label", source.label)
          }
          if (source.url != null && !URL.matches(source.url))
            error("$sourcePath.url", "\"${source.url}\" is not an http(s) URL")
        }
      if (card.verifiedOn != null && card.verifiedOn.toDate() == null)
        error("$path.verifiedOn", "\"${card.verifiedOn}\" is not a date like \"2026-03-14\"")
      if (card.versions == null) error("$path.versions", "missing")
      else {
        if (card.versions.isEmpty()) error("$path.versions", "must exist in at least one language")
        checkLanguages("$path.versions", card.versions)
        card.versions.forEach { (language, version) ->
          val versionPath = "$path.versions.$language"
          if (version.title == null) error("$versionPath.title", "missing")
          else checkNotBlank("$versionPath.title", version.title)
          if (version.body == null) error("$versionPath.body", "missing")
          else checkNotBlank("$versionPath.body", version.body)
          if (version.keywords == null) error("$versionPath.keywords", "missing")
          else
            version.keywords.forEachIndexed { k, keyword ->
              checkNotBlank("$versionPath.keywords[$k]", keyword)
            }
          if (version.needTexts == null) error("$versionPath.needTexts", "missing")
          else
            version.needTexts.forEach { (needId, text) ->
              val needPath = "$versionPath.needTexts.$needId"
              if (needId !in needIds) error(needPath, "no Need with id \"$needId\" in needs")
              checkNotBlank(needPath, text)
            }
        }
      }
    }

  return errors
}

private const val KIND_DRAFT = "draft"
private const val KIND_RELEASE = "release"
private const val ID_RULE = "must be lowercase letters, digits and single hyphens, e.g. \"first-aid\""

/** `YYYY-MM-DD`, a day that exists; null otherwise. */
private fun String.toDate(): LocalDate? =
  if (!DATE.matches(this)) null
  else
    try {
      LocalDate.parse(this)
    } catch (e: DateTimeParseException) {
      null
    }

private fun <T> List<T>.duplicates(): Set<T> =
  groupingBy { it }.eachCount().filterValues { it > 1 }.keys

/** Only called after [validate] found no errors, so every required field is present. */
private fun SnapshotJson.toKnowledgeBase() =
  KnowledgeBase(
    kind = if (kind == KIND_RELEASE) SnapshotKind.RELEASE else SnapshotKind.DRAFT,
    releaseNumber = releaseNumber,
    hash = hash!!,
    languages = languages!!,
    fallbackLanguage = fallbackLanguage!!,
    assistantInstructions = assistantInstructions!!,
    appTexts = appTexts!!,
    cards =
      cards!!.map { card ->
        KnowledgeCard(
          id = card.id!!,
          folder = card.folder!!,
          isTip = card.isTip!!,
          imageIds = card.images!!,
          versions =
            card.versions!!.mapValues { (_, v) ->
              CardVersion(v.title!!, v.body!!, v.keywords!!, v.needTexts!!)
            },
          sources = card.sources!!.map { Source(it.label!!, it.url) },
          verifiedOn = card.verifiedOn?.toDate(),
        )
      },
    images =
      images!!.map { image -> CardImage(image.id!!, image.url!!, image.sha256!!, image.description!!) },
    needs = needs!!.map { Need(it.id!!, it.name!!, it.description!!) },
  )

// Wire format. Every field is nullable so that a missing one is reported by [validate] with a
// readable path instead of a serialization error.

@Serializable
private class SnapshotJson(
  val formatVersion: Int? = null,
  val kind: String? = null,
  val releaseNumber: Int? = null,
  val hash: String? = null,
  val languages: List<String>? = null,
  val fallbackLanguage: String? = null,
  val assistantInstructions: Map<String, String>? = null,
  val appTexts: Map<String, Map<String, String>>? = null,
  val images: List<ImageJson>? = null,
  val needs: List<NeedJson>? = null,
  val cards: List<CardJson>? = null,
)

@Serializable
private class ImageJson(
  val id: String? = null,
  val url: String? = null,
  val sha256: String? = null,
  val description: Map<String, String>? = null,
)

@Serializable
private class CardJson(
  val id: String? = null,
  val folder: List<String>? = null,
  val isTip: Boolean? = null,
  val images: List<String>? = null,
  val versions: Map<String, CardVersionJson>? = null,
  val sources: List<SourceJson>? = null,
  val verifiedOn: String? = null,
)

@Serializable
private class SourceJson(val label: Map<String, String>? = null, val url: String? = null)

@Serializable
private class NeedJson(
  val id: String? = null,
  val name: Map<String, String>? = null,
  val description: Map<String, String>? = null,
)

@Serializable
private class CardVersionJson(
  val title: String? = null,
  val body: String? = null,
  val keywords: List<String>? = null,
  val needTexts: Map<String, String>? = null,
)
