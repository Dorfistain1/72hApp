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

import androidx.lifecycle.ViewModel
import cz.app72h.asistent.core.StudioAccount
import cz.app72h.asistent.data.StudioRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.StateFlow

/** The developer screen's sign-in to the Studio. */
@HiltViewModel
class StudioAccountViewModel @Inject constructor(private val studioRepository: StudioRepository) :
  ViewModel() {
  val canSignIn: Boolean
    get() = studioRepository.canSignIn

  val account: StateFlow<StudioAccount?> = studioRepository.account

  suspend fun signIn(email: String, password: String) {
    studioRepository.signIn(email, password)
  }

  suspend fun signOut() {
    studioRepository.signOut()
  }
}
