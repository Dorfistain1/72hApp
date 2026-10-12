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

import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

// The `dev` app signs in to the Studio with an Author's account to run tests (ADR-0006): Firebase
// Auth and Firestore over their REST interfaces, so the app needs no Firebase SDK.

data class HttpRequest(
  val method: String,
  val url: String,
  val headers: Map<String, String> = emptyMap(),
  val body: String? = null,
)

data class HttpResponse(val code: Int, val body: String)

/** Sends an HTTP request; throws [IOException] only when no response came. */
fun interface HttpClient {
  fun send(request: HttpRequest): HttpResponse
}

/** [HttpClient] over `java.net`; blocks, so call it off the main thread. */
object UrlHttpClient : HttpClient {
  override fun send(request: HttpRequest): HttpResponse {
    val connection = URL(request.url).openConnection() as HttpURLConnection
    try {
      connection.connectTimeout = 15_000
      connection.readTimeout = 30_000
      connection.requestMethod = request.method
      request.headers.forEach { (name, value) -> connection.setRequestProperty(name, value) }
      if (request.body != null) {
        connection.doOutput = true
        connection.outputStream.use { it.write(request.body.toByteArray(Charsets.UTF_8)) }
      }
      val code = connection.responseCode
      val stream = if (code in 200..299) connection.inputStream else connection.errorStream
      return HttpResponse(code, stream?.use { String(it.readBytes(), Charsets.UTF_8) }.orEmpty())
    } finally {
      connection.disconnect()
    }
  }
}

/** Where the Studio is: its Firebase project's Firestore documents, Auth, and web API key. */
data class StudioAddress(
  val apiKey: String,
  /** E.g. `https://firestore.googleapis.com/v1/projects/<id>/databases/(default)/documents`. */
  val documentsUrl: String,
  val authUrl: String = "https://identitytoolkit.googleapis.com",
  val tokenUrl: String = "https://securetoken.googleapis.com",
) {
  /** A document's full name, as Firestore's writes take it. */
  internal fun documentName(path: String) = documentsUrl.substringAfter("/v1/") + "/" + path

  companion object {
    /**
     * The Studio of the Firebase project [projectId]; null when the build has no project or no API
     * key. [firestoreUrl] and [authEmulatorUrl] point at the local emulators instead of the cloud.
     */
    fun of(projectId: String, apiKey: String, firestoreUrl: String?, authEmulatorUrl: String?): StudioAddress? {
      if (projectId.isBlank() || apiKey.isBlank()) return null
      val firestore = (firestoreUrl?.takeIf { it.isNotBlank() } ?: "https://firestore.googleapis.com").trimEnd('/')
      val documents = "$firestore/v1/projects/$projectId/databases/(default)/documents"
      val emulator = authEmulatorUrl?.takeIf { it.isNotBlank() }?.trimEnd('/')
      return if (emulator == null) StudioAddress(apiKey, documents)
      else
        StudioAddress(
          apiKey,
          documents,
          authUrl = "$emulator/identitytoolkit.googleapis.com",
          tokenUrl = "$emulator/securetoken.googleapis.com",
        )
    }
  }
}

/** The Studio account the `dev` app is signed in with. */
data class StudioAccount(
  val uid: String,
  val email: String,
  /** The member's name in the Studio. */
  val name: String,
  /** Keeps the app signed in across starts. */
  val refreshToken: String,
)

/** Where the signed-in [StudioAccount] is kept between app starts; null when signed out. */
interface StudioAccountStore {
  fun read(): StudioAccount?

  fun write(account: StudioAccount?)
}

/** Keeps the [StudioAccount] in [file], e.g. in the app's private storage; no file when signed out. */
class FileStudioAccountStore(private val file: File) : StudioAccountStore {
  override fun read(): StudioAccount? {
    val json = runCatching { Json.parseToJsonElement(file.readText()) as? JsonObject }.getOrNull() ?: return null
    return StudioAccount(
      uid = json.optString("uid") ?: return null,
      email = json.optString("email").orEmpty(),
      name = json.optString("name").orEmpty(),
      refreshToken = json.optString("refreshToken") ?: return null,
    )
  }

  override fun write(account: StudioAccount?) {
    if (account == null) {
      file.delete()
      return
    }
    val json = buildJsonObject {
      put("uid", account.uid)
      put("email", account.email)
      put("name", account.name)
      put("refreshToken", account.refreshToken)
    }
    file.parentFile?.mkdirs()
    // Written beside it and moved over it, so an interrupted write never leaves half a file.
    val next = File(file.path + ".tmp")
    next.writeText(json.toString())
    Files.move(next.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
  }
}

/** Signing in failed; [message] says why, for the team. */
class SignInException(message: String) : Exception(message)

/** Nobody is signed in, or the Studio no longer accepts the sign-in. */
class SignedOutException : Exception("Not signed in to the Studio.")

/**
 * The Studio answered with an error. Unless [retryable], trying again gets the same answer, e.g. the
 * rules refused the request.
 */
class StudioException(message: String, val retryable: Boolean = true) : IOException(message)

/** An error reply as a [StudioException]: a refusal (4xx) is final, except a timeout or a rate limit. */
private fun refusal(response: HttpResponse) =
  StudioException(
    "The Studio refused: ${errorMessage(response)}",
    retryable = response.code !in 400..499 || response.code == 408 || response.code == 429,
  )

/**
 * The `dev` app's sign-in to the Studio, with an Author's email and password as in the Studio.
 * Only members who were not removed are signed in. The account stays signed in across starts,
 * until signed out or the Studio stops accepting it. Calls block on the network.
 */
class StudioSession(
  private val address: StudioAddress,
  private val http: HttpClient,
  private val store: StudioAccountStore,
  private val clock: () -> Long = System::currentTimeMillis,
) {
  private class Token(val value: String, val expiresAt: Long)

  @Volatile private var token: Token? = null

  /** The signed-in account; null when signed out. */
  val account: StudioAccount?
    get() = store.read()

  @Synchronized
  fun signIn(email: String, password: String): StudioAccount {
    val body = buildJsonObject {
      put("email", email.trim())
      put("password", password)
      put("returnSecureToken", true)
    }
    val response =
      http.send(
        HttpRequest(
          "POST",
          "${address.authUrl}/v1/accounts:signInWithPassword?key=${address.apiKey}",
          JSON_HEADERS,
          body.toString(),
        )
      )
    if (response.code !in 200..299) throw SignInException(signInError(errorMessage(response)))
    val reply = parse(response.body)
    val uid = reply.string("localId")
    val idToken = reply.string("idToken")
    val name =
      memberName(uid, idToken) ?: throw SignInException("This account is not a member of the Studio team.")
    val account = StudioAccount(uid, reply.optString("email") ?: email.trim(), name, reply.string("refreshToken"))
    store.write(account)
    token = Token(idToken, expiry(reply.optString("expiresIn")))
    return account
  }

  @Synchronized
  fun signOut() {
    token = null
    store.write(null)
  }

  /** A current ID token for the signed-in account, refreshed when it is about to expire. */
  @Synchronized
  fun idToken(): String {
    token?.takeIf { clock() < it.expiresAt }?.let { return it.value }
    val account = store.read() ?: throw SignedOutException()
    val response =
      http.send(
        HttpRequest(
          "POST",
          "${address.tokenUrl}/v1/token?key=${address.apiKey}",
          mapOf("Content-Type" to "application/x-www-form-urlencoded"),
          "grant_type=refresh_token&refresh_token=${URLEncoder.encode(account.refreshToken, "UTF-8")}",
        )
      )
    if (response.code in 400..499 && response.code != 408 && response.code != 429) {
      // The account was disabled or deleted, or its sign-in revoked: signing in again is needed.
      signOut()
      throw SignedOutException()
    }
    if (response.code !in 200..299) throw refusal(response)
    val reply = parse(response.body)
    val refreshed = reply.string("refresh_token")
    if (refreshed != account.refreshToken) store.write(account.copy(refreshToken = refreshed))
    return Token(reply.string("id_token"), expiry(reply.optString("expires_in"))).also { token = it }.value
  }

  /** The member's name; null when [uid] is no member, or one who was removed. */
  private fun memberName(uid: String, idToken: String): String? {
    val response =
      http.send(HttpRequest("GET", "${address.documentsUrl}/members/$uid", mapOf("Authorization" to "Bearer $idToken")))
    if (response.code == 404 || response.code == 403) return null
    if (response.code !in 200..299) throw SignInException("The Studio refused: ${errorMessage(response)}")
    val fields = parse(response.body)["fields"] as? JsonObject ?: return null
    if (fields.value("removed")?.let { (it as? JsonPrimitive)?.booleanOrNull } != false) return null
    return fields.text("name")
  }

  /** When a token valid for [seconds] expires, a minute early so it never expires in use. */
  private fun expiry(seconds: String?): Long =
    clock() + ((seconds?.toLongOrNull() ?: 3600L) - 60L) * 1000L

  private fun signInError(code: String): String =
    when (code.substringBefore(' ').substringBefore(':')) {
      "INVALID_LOGIN_CREDENTIALS",
      "INVALID_PASSWORD",
      "EMAIL_NOT_FOUND",
      "INVALID_EMAIL",
      "MISSING_PASSWORD" -> "Wrong email or password."
      "USER_DISABLED" -> "This account is disabled."
      "TOO_MANY_ATTEMPTS_TRY_LATER" -> "Too many attempts. Try again later."
      else -> "Signing in failed: $code"
    }
}

/**
 * The Studio's Test Sets, Test Cases and Personas, read as the signed-in member, and where Test
 * Run results are written (`testRuns/{run}` and `testRuns/{run}/answers/{answer}`). Results are
 * only ever created, never changed: the Studio's rules allow nothing else. Calls block on the
 * network.
 */
class StudioTests(
  private val address: StudioAddress,
  private val session: StudioSession,
  private val http: HttpClient,
) : TestResults {
  /** Every Test Set by name, except those being deleted. */
  fun testSets(): List<TestSet> =
    list("testSets")
      .filter { (it.fields.value("deleting") as? JsonPrimitive)?.booleanOrNull != true }
      .map { TestSet(it.id, it.fields.text("name").orEmpty()) }
      .sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.name })

  /** The Test Cases of a Test Set, in the order they were added. */
  fun testCases(testSetId: String): List<TestCase> =
    list("testSets/$testSetId/cases", "orderBy=order&").map {
      TestCase(
        id = it.id,
        question = it.fields.text("question").orEmpty(),
        language = it.fields.text("language").orEmpty(),
        persona = it.fields.text("persona"),
        expectedCards = it.fields.texts("expectedCards"),
        mustSay = it.fields.texts("mustSay"),
        mustNotSay = it.fields.texts("mustNotSay"),
      )
    }

  fun personas(): List<Persona> =
    list("personas").map { Persona(it.id, it.fields.text("name").orEmpty(), it.fields.text("profile").orEmpty()) }

  override fun startRun(run: TestRunInfo) {
    create(
      "testRuns/${run.id}",
      mapOf(
        "testSet" to run.testSetId,
        "testSetName" to run.testSetName,
        "configurations" to run.configurations.map { it.fields() },
        "cases" to run.cases,
      ) + run.state(),
    )
  }

  override fun upload(run: TestRunInfo, answer: UploadedAnswer) {
    val testCase = answer.testCase
    create(
      "testRuns/${run.id}/answers/${answer.id}",
      mapOf(
        "testCase" to testCase.id,
        "order" to answer.order,
        "question" to testCase.question,
        "language" to testCase.language,
        "persona" to testCase.persona,
        "expectedCards" to testCase.expectedCards,
        "mustSay" to testCase.mustSay,
        "mustNotSay" to testCase.mustNotSay,
        "configuration" to answer.configuration.fields(),
        "text" to answer.text,
        "sourceCards" to answer.sourceCardIds,
        "isGuess" to answer.isGuess,
        "isNoInformation" to answer.isNoInformation,
        "expectedCardsFound" to answer.expectedCardsFound,
        "firstWordMs" to answer.firstWordMs,
        "totalMs" to answer.totalMs,
        "needs" to answer.needIds,
        "error" to answer.error,
      ) + run.state(),
    )
  }

  /** What every result records about the state it ran against. */
  private fun TestRunInfo.state(): Map<String, Any?> =
    mapOf(
      "knowledgeBaseHash" to knowledgeBaseHash,
      "releaseNumber" to releaseNumber,
      "appVersion" to appVersion,
      "phone" to phone,
    )

  private fun TestConfiguration.fields(): Map<String, Any?> =
    mapOf("model" to model, "engine" to engine.id, "accelerator" to accelerator, "allowGuesses" to allowGuesses)

  private class Document(val id: String, val fields: JsonObject)

  /** Every document of a collection, page by page. */
  private fun list(collection: String, query: String = ""): List<Document> {
    val documents = mutableListOf<Document>()
    var page: String? = null
    do {
      val url =
        "${address.documentsUrl}/$collection?${query}pageSize=$PAGE_SIZE" +
          (page?.let { "&pageToken=${URLEncoder.encode(it, "UTF-8")}" } ?: "")
      val reply = parse(send("GET", url))
      (reply["documents"] as? JsonArray).orEmpty().forEach { element ->
        val document = element as? JsonObject ?: return@forEach
        val name = (document["name"] as? JsonPrimitive)?.content ?: return@forEach
        documents += Document(name.substringAfterLast('/'), document["fields"] as? JsonObject ?: JsonObject(emptyMap()))
      }
      page = reply.optString("nextPageToken")
    } while (page != null)
    return documents
  }

  /**
   * Creates the document at [path] with [fields], in the signed-in member's name and the Studio's
   * time. When the reply is lost or refused, the document is looked up: if it is there, an earlier
   * try already created it.
   */
  private fun create(path: String, fields: Map<String, Any?>) {
    val write = buildJsonObject {
      putJsonArray("writes") {
        add(
          buildJsonObject {
            putJsonObject("update") {
              put("name", address.documentName(path))
              put("fields", firestoreFields(fields + ("savedBy" to session.account?.uid)))
            }
            putJsonObject("currentDocument") { put("exists", false) }
            putJsonArray("updateTransforms") {
              add(
                buildJsonObject {
                  put("fieldPath", "savedAt")
                  put("setToServerValue", "REQUEST_TIME")
                }
              )
            }
          }
        )
      }
    }
    try {
      send("POST", "${address.documentsUrl}:commit", write.toString())
    } catch (e: IOException) {
      val exists = runCatching { exists(path) }.getOrDefault(false)
      if (!exists) throw e
    }
  }

  private fun exists(path: String): Boolean {
    val response =
      http.send(HttpRequest("GET", "${address.documentsUrl}/$path", authorization()))
    return response.code in 200..299
  }

  private fun send(method: String, url: String, body: String? = null): String {
    val headers = authorization() + if (body != null) JSON_HEADERS else emptyMap()
    val response = http.send(HttpRequest(method, url, headers, body))
    if (response.code !in 200..299) throw refusal(response)
    return response.body
  }

  private fun authorization() = mapOf("Authorization" to "Bearer ${session.idToken()}")

  private companion object {
    const val PAGE_SIZE = 300
  }
}

private val JSON_HEADERS = mapOf("Content-Type" to "application/json; charset=utf-8")

private fun parse(body: String): JsonObject =
  try {
    Json.parseToJsonElement(body) as? JsonObject
  } catch (e: SerializationException) {
    null
  } ?: throw StudioException("The Studio's reply is not JSON")

private fun JsonObject.optString(name: String): String? =
  (this[name] as? JsonPrimitive)?.takeIf { it.isString }?.content

private fun JsonObject.string(name: String): String =
  optString(name) ?: throw StudioException("The Studio's reply has no \"$name\"")

/** The message of a Google API error reply, else its HTTP code. */
private fun errorMessage(response: HttpResponse): String {
  val error = runCatching { Json.parseToJsonElement(response.body) as? JsonObject }.getOrNull()?.get("error")
  return ((error as? JsonObject)?.optString("message")) ?: "HTTP ${response.code}"
}

// Firestore's typed values (https://firebase.google.com/docs/firestore/reference/rest/v1/Value).

private fun JsonObject.value(name: String): JsonElement? =
  (this[name] as? JsonObject)?.values?.firstOrNull()

private fun JsonObject.text(name: String): String? =
  ((this[name] as? JsonObject)?.get("stringValue") as? JsonPrimitive)?.content

private fun JsonObject.texts(name: String): List<String> {
  val values = ((this[name] as? JsonObject)?.get("arrayValue") as? JsonObject)?.get("values") as? JsonArray
  return values.orEmpty().mapNotNull { ((it as? JsonObject)?.get("stringValue") as? JsonPrimitive)?.content }
}

private fun firestoreFields(fields: Map<String, Any?>): JsonObject =
  JsonObject(fields.mapValues { (_, value) -> firestoreValue(value) })

private fun firestoreValue(value: Any?): JsonObject =
  when (value) {
    null -> buildJsonObject { put("nullValue", JsonNull) }
    is String -> buildJsonObject { put("stringValue", value) }
    is Boolean -> buildJsonObject { put("booleanValue", value) }
    is Int,
    is Long -> buildJsonObject { put("integerValue", value.toString()) }
    is List<*> ->
      buildJsonObject {
        putJsonObject("arrayValue") {
          if (value.isNotEmpty()) put("values", buildJsonArray { value.forEach { add(firestoreValue(it)) } })
        }
      }
    is Map<*, *> ->
      buildJsonObject {
        putJsonObject("mapValue") {
          @Suppress("UNCHECKED_CAST")
          put("fields", firestoreFields(value as Map<String, Any?>))
        }
      }
    else -> error("No Firestore value for ${value::class.simpleName}")
  }
