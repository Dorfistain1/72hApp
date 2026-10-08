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

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FlavourTest {
  @Test
  fun onlyTheDevBuildHasTheDeveloperScreen() {
    assertTrue(Flavour.DEV.hasDeveloperScreen)
    assertFalse(Flavour.PROD.hasDeveloperScreen)
  }

  @Test
  fun onlyTheDevBuildMayReadTheDraft() {
    assertTrue(Flavour.DEV.mayReadDraft)
    assertFalse(Flavour.PROD.mayReadDraft)
  }

  @Test
  fun theProdBuildRejectsADraft() {
    val result = loadSnapshot(fixtureText("valid/minimal.json"), Flavour.PROD)

    assertEquals(SnapshotResult.Rejected(listOf("kind: a Draft is only for the dev build")), result)
  }

  @Test
  fun theDevBuildLoadsADraft() {
    val result = loadSnapshot(fixtureText("valid/minimal.json"), Flavour.DEV)

    assertEquals(SnapshotKind.DRAFT, (result as SnapshotResult.Loaded).knowledgeBase.kind)
  }

  @Test
  fun theProdBuildLoadsARelease() {
    val result = loadSnapshot(fixtureText("valid/full.json"), Flavour.PROD)

    assertEquals(SnapshotKind.RELEASE, (result as SnapshotResult.Loaded).knowledgeBase.kind)
  }

  @Test
  fun theBuildNamesItsFlavour() {
    assertEquals(Flavour.DEV, Flavour.fromBuildName("dev"))
    assertEquals(Flavour.PROD, Flavour.fromBuildName("prod"))
  }

  @Test
  fun anUnknownBuildIsTreatedAsProd() {
    // A Citizen must never get Draft access or the developer screen by a misnamed build.
    assertEquals(Flavour.PROD, Flavour.fromBuildName(""))
    assertEquals(Flavour.PROD, Flavour.fromBuildName("staging"))
  }
}
