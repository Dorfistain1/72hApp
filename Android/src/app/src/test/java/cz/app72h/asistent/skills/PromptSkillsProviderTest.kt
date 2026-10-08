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

package cz.app72h.asistent.skills

import cz.app72h.asistent.core.Skill
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** What the load_skill tool finds when the model asks for a Knowledge Card Skill. */
class PromptSkillsProviderTest {
  private val blackout = Skill("blackout", "Power outage", "# Power outage\n\nSwitch off appliances.")
  private val water = Skill("water", "Drinking water", "# Drinking water\n\nBoil it.")
  private val loaded = mutableListOf<Skill>()
  private val provider = PromptSkillsProvider(listOf(blackout, water)) { loaded += it }

  @Test
  fun loadingASkillReturnsItsInstructionsAndReportsIt() {
    val skill = runBlocking { provider.loadSkill("blackout") }

    assertEquals("# Power outage\n\nSwitch off appliances.", skill?.instructions)
    assertEquals(listOf(blackout), loaded)
  }

  @Test
  fun aQuotedOrCapitalizedNameStillLoadsTheSkill() {
    runBlocking { provider.loadSkill(" \"Water\" ") }

    assertEquals(listOf(water), loaded)
  }

  @Test
  fun anUnknownNameLoadsNothing() {
    assertNull(runBlocking { provider.loadSkill("bread") })
    assertEquals(emptyList<Skill>(), loaded)
  }

  @Test
  fun offersEverySkillOfThePrompt() {
    val offered = runBlocking { provider.getAvailableSkills() }

    assertEquals(listOf("blackout", "water"), offered.map { it.name })
    assertEquals(listOf("Power outage", "Drinking water"), offered.map { it.description })
  }
}
