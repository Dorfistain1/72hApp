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

package cz.app72h.asistent.data

import android.content.Context
import cz.app72h.asistent.BuildConfig
import cz.app72h.asistent.core.FileStudioAccountStore
import cz.app72h.asistent.core.StudioAccount
import cz.app72h.asistent.core.StudioAddress
import cz.app72h.asistent.core.StudioSession
import cz.app72h.asistent.core.StudioTests
import cz.app72h.asistent.core.UrlHttpClient
import cz.app72h.asistent.di.IoDispatcher
import dagger.hilt.android.qualifiers.ApplicationContext
import java.io.File
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext

/** Where the signed-in Studio account is kept: not backed up, so it never leaves the phone. */
private const val ACCOUNT_FILE = "studio-account.json"

/**
 * The `dev` app's sign-in to the Studio with an Author's account, needed only to run tests
 * (ADR-0006). Without it the app works as before. It stays signed in across starts.
 */
@Singleton
class StudioRepository
@Inject
constructor(
  @ApplicationContext context: Context,
  @IoDispatcher private val ioDispatcher: CoroutineDispatcher,
) {
  /** Null when the build has no Studio project or API key to sign in with. */
  private val address: StudioAddress? =
    StudioAddress.of(
      projectId = BuildConfig.STUDIO_PROJECT_ID,
      apiKey = BuildConfig.STUDIO_API_KEY,
      firestoreUrl = BuildConfig.STUDIO_FIRESTORE_URL,
      authEmulatorUrl = BuildConfig.STUDIO_AUTH_EMULATOR_URL,
    )

  private val store = FileStudioAccountStore(File(context.noBackupFilesDir, ACCOUNT_FILE))

  private val session = address?.let { StudioSession(it, UrlHttpClient, store) }

  /** The Studio's tests and where results go; null when the build cannot sign in. */
  val tests: StudioTests? = address?.let { StudioTests(it, session!!, UrlHttpClient) }

  val canSignIn: Boolean
    get() = session != null

  private val _account = MutableStateFlow(session?.account)

  /** The signed-in account; null when signed out. */
  val account: StateFlow<StudioAccount?> = _account.asStateFlow()

  /** Signs in with an Author's Studio email and password; throws with a message saying why not. */
  suspend fun signIn(email: String, password: String): StudioAccount =
    withContext(ioDispatcher) {
      val session = checkNotNull(session) { "This build cannot sign in" }
      session.signIn(email, password).also { _account.value = it }
    }

  suspend fun signOut() =
    withContext(ioDispatcher) {
      session?.signOut()
      _account.value = null
    }

  /** Follows a sign-in the Studio stopped accepting while it was used. */
  fun refreshAccount() {
    _account.value = session?.account
  }
}
