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

import cz.app72h.asistent.proto.Skill
import cz.app72h.asistent.core.Skill as KnowledgeCardSkill

/**
 * Offers the Knowledge Card Skills of one prompt to [cz.app72h.asistent.tools.LoadSkillTool] and
 * reports each Skill the model loads to [onSkillLoaded], so the answer engine knows its sources.
 */
class PromptSkillsProvider(
  private val skills: List<KnowledgeCardSkill>,
  private val onSkillLoaded: (KnowledgeCardSkill) -> Unit,
) : SkillsProvider {
  override suspend fun loadSkills(defaultDisabledSkills: Set<String>) {}

  override suspend fun getAvailableSkills(): List<Skill> = skills.map { it.toProto() }

  /** Card ids are lowercase; the model may still quote, pad or capitalize the name. */
  override suspend fun loadSkill(skillName: String): Skill? {
    val name = skillName.trim().trim('"', '\'').trim().lowercase()
    val skill = skills.firstOrNull { it.name == name } ?: return null
    onSkillLoaded(skill)
    return skill.toProto()
  }
}

private fun KnowledgeCardSkill.toProto(): Skill =
  Skill.newBuilder()
    .setName(name)
    .setDescription(description)
    .setInstructions(instructions)
    .setBuiltIn(true)
    .setSelected(true)
    .build()
