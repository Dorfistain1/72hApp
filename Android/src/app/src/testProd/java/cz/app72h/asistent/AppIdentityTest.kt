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

package cz.app72h.asistent

import cz.app72h.asistent.core.Flavour
import cz.app72h.asistent.ui.developer.developerScreen
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * Guards the Citizens' build: its own id, so it installs beside Google's Edge Gallery and the dev
 * build (see docs/naming.md), and no developer screen.
 */
class AppIdentityTest {
  @Test
  fun applicationIdIsOurs() {
    assertEquals("cz.app72h.asistent", BuildConfig.APPLICATION_ID)
  }

  @Test
  fun theBuildIsProd() {
    assertEquals(Flavour.PROD, appFlavour)
  }

  @Test
  fun thereIsNoDeveloperScreen() {
    assertNull(developerScreen)
  }
}
