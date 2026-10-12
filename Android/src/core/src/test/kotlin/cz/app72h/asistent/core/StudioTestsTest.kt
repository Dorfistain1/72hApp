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
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class StudioTestsTest {
  private val address =
    StudioAddress(
      apiKey = "key-1",
      documentsUrl = "https://firestore.example/v1/projects/p-1/databases/(default)/documents",
      authUrl = "https://auth.example",
      tokenUrl = "https://token.example",
    )

  private val docs = address.documentsUrl

  /** Answers each request by the first handler whose prefix "METHOD url" it starts with. */
  private class FakeHttp : HttpClient {
    val handlers = mutableListOf<Pair<String, (HttpRequest) -> HttpResponse>>()
    val requests = mutableListOf<HttpRequest>()

    fun on(prefix: String, handler: (HttpRequest) -> HttpResponse) {
      handlers.add(0, prefix to handler)
    }

    override fun send(request: HttpRequest): HttpResponse {
      requests += request
      val key = "${request.method} ${request.url}"
      val handler = handlers.firstOrNull { key.startsWith(it.first) }?.second ?: return HttpResponse(404, "{}")
      return handler(request)
    }
  }

  private class MemoryStore(var account: StudioAccount? = null) : StudioAccountStore {
    override fun read() = account

    override fun write(account: StudioAccount?) {
      this.account = account
    }
  }

  private val http = FakeHttp()
  private val store = MemoryStore()
  private var now = 0L
  private val session = StudioSession(address, http, store, clock = { now })
  private val tests = StudioTests(address, session, http)

  private fun ok(body: String) = HttpResponse(200, body)

  private fun signedIn() {
    http.on("POST https://auth.example/v1/accounts:signInWithPassword?key=key-1") {
      ok("""{"idToken":"id-1","refreshToken":"refresh-1","localId":"uid-1","email":"jana@example.com","expiresIn":"3600"}""")
    }
    http.on("GET $docs/members/uid-1") {
      ok("""{"name":"$docs/members/uid-1","fields":{"name":{"stringValue":"Jana"},"removed":{"booleanValue":false}}}""")
    }
  }

  @Test
  fun signingInKeepsTheAccountOnThePhone() {
    signedIn()

    val account = session.signIn(" jana@example.com ", "secret-123")

    assertEquals(StudioAccount("uid-1", "jana@example.com", "Jana", "refresh-1"), account)
    assertEquals(account, store.account)
    val body = Json.parseToJsonElement(http.requests.first().body!!).jsonObject
    assertEquals("jana@example.com", body["email"]!!.jsonPrimitive.content)
    assertEquals("secret-123", body["password"]!!.jsonPrimitive.content)
    assertEquals("Bearer id-1", http.requests.last().headers["Authorization"])
  }

  @Test
  fun wrongCredentialsAreSaidPlainly() {
    http.on("POST https://auth.example/") {
      HttpResponse(400, """{"error":{"code":400,"message":"INVALID_LOGIN_CREDENTIALS"}}""")
    }

    val e = expectFailure<SignInException> { session.signIn("jana@example.com", "wrong") }

    assertEquals("Wrong email or password.", e.message)
    assertNull(store.account)
  }

  @Test
  fun anAccountThatIsNotAMemberIsNotSignedIn() {
    signedIn()
    http.on("GET $docs/members/uid-1") { HttpResponse(404, "{}") }

    val e = expectFailure<SignInException> { session.signIn("jana@example.com", "secret-123") }

    assertEquals("This account is not a member of the Studio team.", e.message)
    assertNull(store.account)
  }

  @Test
  fun aRemovedAuthorIsNotSignedIn() {
    signedIn()
    http.on("GET $docs/members/uid-1") {
      ok("""{"fields":{"name":{"stringValue":"Jana"},"removed":{"booleanValue":true}}}""")
    }

    expectFailure<SignInException> { session.signIn("jana@example.com", "secret-123") }

    assertNull(store.account)
  }

  @Test
  fun signingOutForgetsTheAccount() {
    signedIn()
    session.signIn("jana@example.com", "secret-123")

    session.signOut()

    assertNull(store.account)
    expectFailure<SignedOutException> { session.idToken() }
  }

  @Test
  fun anExpiredTokenIsRefreshedWithTheKeptRefreshToken() {
    signedIn()
    session.signIn("jana@example.com", "secret-123")
    http.on("POST https://token.example/v1/token?key=key-1") {
      ok("""{"id_token":"id-2","refresh_token":"refresh-2","user_id":"uid-1","expires_in":"3600"}""")
    }

    assertEquals("id-1", session.idToken())
    now = 3_600_000L

    assertEquals("id-2", session.idToken())
    assertEquals("grant_type=refresh_token&refresh_token=refresh-1", http.requests.last().body)
    assertEquals("refresh-2", store.account?.refreshToken)
  }

  @Test
  fun anAccountKeptFromAnEarlierStartIsUsedWithoutSigningIn() {
    store.account = StudioAccount("uid-1", "jana@example.com", "Jana", "refresh-1")
    http.on("POST https://token.example/") {
      ok("""{"id_token":"id-2","refresh_token":"refresh-1","user_id":"uid-1","expires_in":"3600"}""")
    }

    assertEquals("id-2", StudioSession(address, http, store, clock = { now }).idToken())
  }

  @Test
  fun aRefreshTokenTheStudioRefusesSignsOut() {
    store.account = StudioAccount("uid-1", "jana@example.com", "Jana", "refresh-1")
    http.on("POST https://token.example/") {
      HttpResponse(400, """{"error":{"code":400,"message":"TOKEN_EXPIRED"}}""")
    }

    expectFailure<SignedOutException> { session.idToken() }

    assertNull(store.account)
  }

  @Test
  fun aRateLimitedRefreshKeepsTheAccountAndIsTriedAgain() {
    store.account = StudioAccount("uid-1", "jana@example.com", "Jana", "refresh-1")
    http.on("POST https://token.example/") {
      HttpResponse(429, """{"error":{"code":429,"message":"TOO_MANY_ATTEMPTS_TRY_LATER"}}""")
    }

    val e = expectFailure<StudioException> { session.idToken() }

    assertTrue(e.retryable)
    assertEquals("refresh-1", store.account?.refreshToken)
  }

  @Test
  fun aRefusalIsFinalButAnOutageIsNot() {
    signedIn()
    session.signIn("jana@example.com", "secret-123")
    http.on("GET $docs/personas") { HttpResponse(403, """{"error":{"message":"Missing or insufficient permissions."}}""") }
    assertEquals(false, expectFailure<StudioException> { tests.personas() }.retryable)

    http.on("GET $docs/personas") { HttpResponse(503, "{}") }
    assertEquals(true, expectFailure<StudioException> { tests.personas() }.retryable)
  }

  @Test
  fun anOfflineRefreshKeepsTheAccount() {
    store.account = StudioAccount("uid-1", "jana@example.com", "Jana", "refresh-1")
    http.on("POST https://token.example/") { throw IOException("offline") }

    expectFailure<IOException> { session.idToken() }

    assertEquals("refresh-1", store.account?.refreshToken)
  }

  @Test
  fun testSetsAreListedByNameAcrossPagesWithoutThoseBeingDeleted() {
    signedIn()
    session.signIn("jana@example.com", "secret-123")
    http.on("GET $docs/testSets?pageSize=300") {
      ok(
        """{"documents":[
          {"name":"projects/p-1/databases/(default)/documents/testSets/s2","fields":{"name":{"stringValue":"water"}}},
          {"name":"projects/p-1/databases/(default)/documents/testSets/s3","fields":{"name":{"stringValue":"Old"},"deleting":{"booleanValue":true}}}
        ],"nextPageToken":"page-2"}"""
      )
    }
    http.on("GET $docs/testSets?pageSize=300&pageToken=page-2") {
      ok("""{"documents":[{"name":"projects/p-1/databases/(default)/documents/testSets/s1","fields":{"name":{"stringValue":"Blackout"}}}]}""")
    }

    assertEquals(listOf(TestSet("s1", "Blackout"), TestSet("s2", "water")), tests.testSets())
    assertEquals("Bearer id-1", http.requests.last().headers["Authorization"])
  }

  @Test
  fun anEmptyCollectionListsNothing() {
    signedIn()
    session.signIn("jana@example.com", "secret-123")
    http.on("GET $docs/personas") { ok("{}") }

    assertEquals(emptyList<Persona>(), tests.personas())
  }

  @Test
  fun testCasesAreReadInTheirOrder() {
    signedIn()
    session.signIn("jana@example.com", "secret-123")
    http.on("GET $docs/testSets/s1/cases?orderBy=order&pageSize=300") {
      ok(
        """{"documents":[{"name":"projects/p-1/databases/(default)/documents/testSets/s1/cases/c1","fields":{
          "question":{"stringValue":"Nejde proud?"},"language":{"stringValue":"cs"},"persona":{"nullValue":null},
          "expectedCards":{"arrayValue":{"values":[{"stringValue":"blackout"}]}},
          "mustSay":{"arrayValue":{"values":[{"stringValue":"Use a torch"}]}},"mustNotSay":{"arrayValue":{}},
          "order":{"integerValue":"0"}}}]}"""
      )
    }

    assertEquals(
      listOf(TestCase("c1", "Nejde proud?", "cs", null, listOf("blackout"), listOf("Use a torch"), emptyList())),
      tests.testCases("s1"),
    )
  }

  @Test
  fun personasAreRead() {
    signedIn()
    session.signIn("jana@example.com", "secret-123")
    http.on("GET $docs/personas") {
      ok("""{"documents":[{"name":"projects/p-1/databases/(default)/documents/personas/p1","fields":{"name":{"stringValue":"Senior"},"profile":{"stringValue":"I am 80."}}}]}""")
    }

    assertEquals(listOf(Persona("p1", "Senior", "I am 80.")), tests.personas())
  }

  @Test
  fun aRefusedReadSaysWhy() {
    signedIn()
    session.signIn("jana@example.com", "secret-123")
    http.on("GET $docs/personas") {
      HttpResponse(403, """{"error":{"code":403,"message":"Missing or insufficient permissions.","status":"PERMISSION_DENIED"}}""")
    }

    val e = expectFailure<IOException> { tests.personas() }

    assertEquals("The Studio refused: Missing or insufficient permissions.", e.message)
  }

  private val configuration = TestConfiguration("Gemma", AnswerEngine.SKILLS, "GPU", allowGuesses = false)

  private val run =
    TestRunInfo(
      id = "run-1",
      testSetId = "s1",
      testSetName = "Blackout",
      configurations = listOf(configuration),
      cases = 1,
      knowledgeBaseHash = "sha256:abc",
      releaseNumber = null,
      appVersion = "1.0.21-dev",
      phone = "samsung SM-A556B",
    )

  private val answer =
    UploadedAnswer(
      id = "0-c1",
      testCase = TestCase("c1", "Nejde proud?", "cs", "p1", listOf("blackout"), listOf("Use a torch"), emptyList()),
      order = 0,
      configuration = configuration,
      text = "Use a torch.",
      sourceCardIds = listOf("blackout"),
      isGuess = false,
      isNoInformation = false,
      expectedCardsFound = true,
      firstWordMs = 1200,
      totalMs = 5400,
      needIds = listOf("mobility"),
      error = null,
    )

  /** The one write of the last commit. */
  private fun committedWrite(): JsonObject {
    val commit = http.requests.last { it.url == "$docs:commit" }
    return Json.parseToJsonElement(commit.body!!).jsonObject["writes"]!!.jsonArray.single().jsonObject
  }

  private fun JsonObject.field(name: String) = this["update"]!!.jsonObject["fields"]!!.jsonObject[name]

  @Test
  fun aRunIsCreatedInTheSignedInMembersNameNow() {
    signedIn()
    session.signIn("jana@example.com", "secret-123")
    http.on("POST $docs:commit") { ok("{}") }

    tests.startRun(run)

    val write = committedWrite()
    assertEquals(
      "projects/p-1/databases/(default)/documents/testRuns/run-1",
      write["update"]!!.jsonObject["name"]!!.jsonPrimitive.content,
    )
    assertEquals("""{"exists":false}""", write["currentDocument"].toString())
    assertEquals(
      """[{"fieldPath":"savedAt","setToServerValue":"REQUEST_TIME"}]""",
      write["updateTransforms"].toString(),
    )
    assertEquals("""{"stringValue":"uid-1"}""", write.field("savedBy").toString())
    assertEquals("""{"stringValue":"Blackout"}""", write.field("testSetName").toString())
    assertEquals("""{"nullValue":null}""", write.field("releaseNumber").toString())
    assertEquals("""{"integerValue":"1"}""", write.field("cases").toString())
    assertEquals(
      """{"arrayValue":{"values":[{"mapValue":{"fields":{"model":{"stringValue":"Gemma"},"engine":{"stringValue":"skills"},"accelerator":{"stringValue":"GPU"},"allowGuesses":{"booleanValue":false}}}}]}}""",
      write.field("configurations").toString(),
    )
  }

  @Test
  fun anAnswerIsUploadedWithEverythingTheStudioRatesItBy() {
    signedIn()
    session.signIn("jana@example.com", "secret-123")
    http.on("POST $docs:commit") { ok("{}") }

    tests.upload(run, answer)

    val write = committedWrite()
    assertEquals(
      "projects/p-1/databases/(default)/documents/testRuns/run-1/answers/0-c1",
      write["update"]!!.jsonObject["name"]!!.jsonPrimitive.content,
    )
    val fields = write["update"]!!.jsonObject["fields"]!!.jsonObject
    assertEquals(
      setOf(
        "testCase", "order", "question", "language", "persona", "expectedCards", "mustSay", "mustNotSay",
        "configuration", "text", "sourceCards", "isGuess", "isNoInformation", "expectedCardsFound",
        "firstWordMs", "totalMs", "needs", "error", "knowledgeBaseHash", "releaseNumber", "appVersion",
        "phone", "savedBy",
      ),
      fields.keys,
    )
    assertEquals("""{"stringValue":"c1"}""", write.field("testCase").toString())
    assertEquals("""{"integerValue":"1200"}""", write.field("firstWordMs").toString())
    assertEquals("""{"booleanValue":true}""", write.field("expectedCardsFound").toString())
    assertEquals("""{"arrayValue":{"values":[{"stringValue":"mobility"}]}}""", write.field("needs").toString())
    assertEquals("""{"arrayValue":{}}""", write.field("mustNotSay").toString())
    assertEquals("""{"nullValue":null}""", write.field("error").toString())
    assertEquals("""{"stringValue":"sha256:abc"}""", write.field("knowledgeBaseHash").toString())
  }

  @Test
  fun anUploadWhoseReplyWasLostButThatArrivedCountsAsDone() {
    signedIn()
    session.signIn("jana@example.com", "secret-123")
    http.on("POST $docs:commit") { throw IOException("connection reset") }
    http.on("GET $docs/testRuns/run-1/answers/0-c1") { ok("""{"name":"x"}""") }

    tests.upload(run, answer)
  }

  @Test
  fun anUploadThatDidNotArriveFails() {
    signedIn()
    session.signIn("jana@example.com", "secret-123")
    http.on("POST $docs:commit") { throw IOException("connection reset") }

    val e = expectFailure<IOException> { tests.upload(run, answer) }

    assertEquals("connection reset", e.message)
  }

  @Test
  fun aRefusedUploadOfAnAnswerNotThereFails() {
    signedIn()
    session.signIn("jana@example.com", "secret-123")
    http.on("POST $docs:commit") {
      HttpResponse(403, """{"error":{"code":403,"message":"Missing or insufficient permissions."}}""")
    }

    val e = expectFailure<IOException> { tests.startRun(run) }

    assertTrue(e.message!!.contains("Missing or insufficient permissions."))
  }

  @Test
  fun anAddressIsMadeFromTheProjectAndOptionalEmulators() {
    val cloud = StudioAddress.of(projectId = "happ", apiKey = "k", firestoreUrl = null, authEmulatorUrl = null)
    assertEquals("https://firestore.googleapis.com/v1/projects/happ/databases/(default)/documents", cloud?.documentsUrl)
    assertEquals("https://identitytoolkit.googleapis.com", cloud?.authUrl)
    assertEquals("https://securetoken.googleapis.com", cloud?.tokenUrl)

    val local =
      StudioAddress.of(projectId = "demo-72h", apiKey = "k", firestoreUrl = "http://127.0.0.1:8080/", authEmulatorUrl = "http://127.0.0.1:9099")
    assertEquals("http://127.0.0.1:8080/v1/projects/demo-72h/databases/(default)/documents", local?.documentsUrl)
    assertEquals("http://127.0.0.1:9099/identitytoolkit.googleapis.com", local?.authUrl)
    assertEquals("http://127.0.0.1:9099/securetoken.googleapis.com", local?.tokenUrl)

    assertNull(StudioAddress.of(projectId = "", apiKey = "k", firestoreUrl = null, authEmulatorUrl = null))
    assertNull(StudioAddress.of(projectId = "happ", apiKey = "", firestoreUrl = null, authEmulatorUrl = null))
  }

  @get:Rule val folder = TemporaryFolder()

  @Test
  fun theAccountIsKeptInAFileUntilSignedOut() {
    val file = java.io.File(folder.root, "account/studio-account.json")
    val account = StudioAccount("uid-1", "jana@example.com", "Jana", "refresh-1")

    assertNull(FileStudioAccountStore(file).read())
    FileStudioAccountStore(file).write(account)
    assertEquals(account, FileStudioAccountStore(file).read())

    FileStudioAccountStore(file).write(null)
    assertNull(FileStudioAccountStore(file).read())
  }

  @Test
  fun anUnreadableAccountFileIsSignedOut() {
    val file = folder.newFile("studio-account.json").apply { writeText("{not json") }

    assertNull(FileStudioAccountStore(file).read())
  }

  private inline fun <reified E : Throwable> expectFailure(block: () -> Unit): E {
    try {
      block()
    } catch (e: Throwable) {
      if (e is E) return e
      throw e
    }
    fail("expected ${E::class.simpleName}")
    error("unreachable")
  }
}
