/*
 * Copyright 2025 Google LLC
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

import androidx.annotation.StringRes
import cz.app72h.asistent.R
import kotlin.math.abs

private const val MIN_MAX_TOKEN = 100
private const val MAX_MAX_TOKEN = 4096
private const val MIN_TOPK = 1
private const val MAX_TOPK = 100
private const val MIN_TOPP = 0.0f
private const val MAX_TOPP = 1.0f
private const val MIN_TEMPERATURE = 0.0f
private const val MAX_TEMPERATURE = 2.0f
private const val MAX_TEMPERATURE_AI_CORE = 1.0f

/**
 * The types of configuration editors available.
 *
 * This enum defines the different UI components used to edit configuration values. Each type
 * corresponds to a specific editor widget, such as a slider or a switch.
 */
enum class ConfigEditorType {
  LABEL,
  NUMBER_SLIDER,
  BOOLEAN_SWITCH,
  SEGMENTED_BUTTON,
  BOTTOMSHEET_SELECTOR,
}

/** The data types of configuration values. */
enum class ValueType {
  INT,
  FLOAT,
  DOUBLE,
  STRING,
  BOOLEAN,
}

data class ConfigKey(val id: String, val label: String, @StringRes val labelRes: Int)

object ConfigKeys {
  val MAX_TOKENS = ConfigKey("max_tokens", "Max tokens", R.string.config_label_max_tokens)
  val MAX_OUTPUT_TOKENS =
    ConfigKey("max_output_tokens", "Max output tokens", R.string.config_label_max_output_tokens)
  val TOPK = ConfigKey("topk", "TopK", R.string.config_label_topk)
  val TOPP = ConfigKey("topp", "TopP", R.string.config_label_topp)
  val TEMPERATURE = ConfigKey("temperature", "Temperature", R.string.config_label_temperature)
  val DEFAULT_MAX_TOKENS =
    ConfigKey("default_max_tokens", "Default max tokens", R.string.config_label_default_max_tokens)
  val ENABLE_THINKING =
    ConfigKey("enable_thinking", "Enable thinking", R.string.config_label_enable_thinking)
  val ENABLE_SPECULATIVE_DECODING =
    ConfigKey(
      "enable_speculative_decoding",
      "Enable speculative decoding",
      R.string.config_label_enable_speculative_decoding,
    )
  val ENABLE_AUTO_CONTEXT_COMPACT =
    ConfigKey(
      "enable_auto_context_compact",
      "Automatically compress context",
      R.string.config_label_enable_context_compression,
    )
  val MAX_RESULT_COUNT =
    ConfigKey("max_result_count", "Max result count", R.string.config_label_max_result_count)
  val ACCELERATOR = ConfigKey("accelerator", "Accelerator", R.string.config_label_accelerator)
}

/**
 * Base class for configuration settings.
 *
 * @param type The type of configuration editor.
 * @param key The unique key for the configuration setting.
 * @param defaultValue The default value for the configuration setting.
 * @param valueType The data type of the configuration value.
 * @param needReinitialization Indicates whether the model needs to be reinitialized after changing
 *   this config.
 */
open class Config(
  val type: ConfigEditorType,
  open val key: ConfigKey,
  open val defaultValue: Any,
  open val valueType: ValueType,
  // Changes on any configs with this field set to true will automatically trigger a model
  // re-initialization.
  open val needReinitialization: Boolean = true,
) {
  companion object {
    /** Returns whether the context compaction feature is enabled via feature flags. */
    fun isContextCompactEnabled(): Boolean = false

  }
}

/** Configuration setting for a label. */
class LabelConfig(override val key: ConfigKey, override val defaultValue: String = "") :
  Config(
    type = ConfigEditorType.LABEL,
    key = key,
    defaultValue = defaultValue,
    valueType = ValueType.STRING,
  )

/**
 * Configuration setting for a number slider.
 *
 * @param sliderMin The minimum value of the slider.
 * @param sliderMax The maximum value of the slider.
 */
class NumberSliderConfig(
  override val key: ConfigKey,
  val sliderMin: Float,
  val sliderMax: Float,
  override val defaultValue: Float,
  override val valueType: ValueType,
  override val needReinitialization: Boolean = true,
) :
  Config(
    type = ConfigEditorType.NUMBER_SLIDER,
    key = key,
    defaultValue = defaultValue,
    valueType = valueType,
  )

/** Configuration setting for a boolean switch. */
class BooleanSwitchConfig(
  override val key: ConfigKey,
  override val defaultValue: Boolean,
  override val needReinitialization: Boolean = true,
  @StringRes val descriptionRes: Int? = null,
  val description: String = "",
) :
  Config(
    type = ConfigEditorType.BOOLEAN_SWITCH,
    key = key,
    defaultValue = defaultValue,
    valueType = ValueType.BOOLEAN,
  )

/** Configuration setting for a segmented button. */
class SegmentedButtonConfig(
  override val key: ConfigKey,
  override val defaultValue: String,
  val options: List<String>,
  val allowMultiple: Boolean = false,
) :
  Config(
    type = ConfigEditorType.SEGMENTED_BUTTON,
    key = key,
    defaultValue = defaultValue,
    // The emitted value will be comma-separated labels when allowMultiple=true.
    valueType = ValueType.STRING,
  )

/** Configuration setting for a bottom sheet selector. */
class BottomSheetSelectorConfig(
  override val key: ConfigKey,
  override val defaultValue: String,
  val options: List<BottomSheetSelectorItem>,
  @StringRes val bottomSheetTitleResId: Int? = null,
) :
  Config(
    type = ConfigEditorType.BOTTOMSHEET_SELECTOR,
    key = key,
    defaultValue = defaultValue,
    valueType = ValueType.STRING,
  )

data class BottomSheetSelectorItem(val label: String)

fun convertValueToTargetType(value: Any, valueType: ValueType): Any {
  return when (valueType) {
    ValueType.INT ->
      when (value) {
        is Int -> value
        is Float -> value.toInt()
        is Double -> value.toInt()
        is String -> value.toIntOrNull() ?: ""
        is Boolean -> if (value) 1 else 0
        else -> ""
      }

    ValueType.FLOAT ->
      when (value) {
        is Int -> value.toFloat()
        is Float -> value
        is Double -> value.toFloat()
        is String -> value.toFloatOrNull() ?: ""
        is Boolean -> if (value) 1f else 0f
        else -> ""
      }

    ValueType.DOUBLE ->
      when (value) {
        is Int -> value.toDouble()
        is Float -> value.toDouble()
        is Double -> value
        is String -> value.toDoubleOrNull() ?: ""
        is Boolean -> if (value) 1.0 else 0.0
        else -> ""
      }

    ValueType.BOOLEAN ->
      when (value) {
        is Int -> value == 0
        is Boolean -> value
        is Float -> abs(value) > 1e-6
        is Double -> abs(value) > 1e-6
        is String -> value.isNotEmpty()
        else -> false
      }

    ValueType.STRING -> value.toString()
  }
}

private fun createMaxTokensSliderConfig(
  key: ConfigKey,
  sliderMin: Int = MIN_MAX_TOKEN,
  sliderMax: Int = MAX_MAX_TOKEN,
  defaultValue: Int = DEFAULT_MAX_TOKEN,
): NumberSliderConfig =
  NumberSliderConfig(
    key = key,
    sliderMin = sliderMin.toFloat(),
    sliderMax = sliderMax.toFloat(),
    defaultValue = defaultValue.toFloat(),
    valueType = ValueType.INT,
  )

private fun createTopKSliderConfig(
  key: ConfigKey = ConfigKeys.TOPK,
  defaultValue: Int = DEFAULT_TOPK,
): NumberSliderConfig =
  NumberSliderConfig(
    key = key,
    sliderMin = MIN_TOPK.toFloat(),
    sliderMax = MAX_TOPK.toFloat(),
    defaultValue = defaultValue.toFloat(),
    valueType = ValueType.INT,
  )

private fun createTopPSliderConfig(
  key: ConfigKey = ConfigKeys.TOPP,
  defaultValue: Float = DEFAULT_TOPP,
): NumberSliderConfig =
  NumberSliderConfig(
    key = key,
    sliderMin = MIN_TOPP,
    sliderMax = MAX_TOPP,
    defaultValue = defaultValue,
    valueType = ValueType.FLOAT,
  )

private fun createTemperatureSliderConfig(
  key: ConfigKey = ConfigKeys.TEMPERATURE,
  sliderMax: Float = MAX_TEMPERATURE,
  defaultValue: Float = DEFAULT_TEMPERATURE,
): NumberSliderConfig =
  NumberSliderConfig(
    key = key,
    sliderMin = MIN_TEMPERATURE,
    sliderMax = sliderMax,
    defaultValue = defaultValue,
    valueType = ValueType.FLOAT,
  )

fun createLlmChatConfigs(
  defaultMaxToken: Int = DEFAULT_MAX_TOKEN,
  defaultMaxContextLength: Int? = null,
  defaultTopK: Int = DEFAULT_TOPK,
  defaultTopP: Float = DEFAULT_TOPP,
  defaultTemperature: Float = DEFAULT_TEMPERATURE,
  accelerators: List<Accelerator> = DEFAULT_ACCELERATORS,
  supportThinking: Boolean = false,
  supportSpeculativeDecoding: Boolean = false,
  supportContextCompression: Boolean = true,
): List<Config> {
  var maxTokensConfig: Config =
    LabelConfig(key = ConfigKeys.MAX_TOKENS, defaultValue = "$defaultMaxToken")
  if (defaultMaxContextLength != null) {
    maxTokensConfig =
      createMaxTokensSliderConfig(
        key = ConfigKeys.MAX_TOKENS,
        sliderMin = 2000,
        sliderMax = defaultMaxContextLength,
        defaultValue = defaultMaxToken,
      )
  }
  val configs =
    listOf(
        maxTokensConfig,
        createTopKSliderConfig(defaultValue = defaultTopK),
        createTopPSliderConfig(defaultValue = defaultTopP),
        createTemperatureSliderConfig(defaultValue = defaultTemperature),
        SegmentedButtonConfig(
          key = ConfigKeys.ACCELERATOR,
          defaultValue = accelerators[0].label,
          options = accelerators.map { it.label },
        ),
      )
      .toMutableList()

  if (supportThinking) {
    configs.add(BooleanSwitchConfig(key = ConfigKeys.ENABLE_THINKING, defaultValue = false))
  }
  if (supportSpeculativeDecoding) {
    configs.add(
      BooleanSwitchConfig(key = ConfigKeys.ENABLE_SPECULATIVE_DECODING, defaultValue = false)
    )
  }
  if (supportContextCompression && Config.isContextCompactEnabled()) {
    configs.add(createAutoContextCompactConfig())
  }
  return configs
}

/**
 * Creates the configuration settings for an LLM model that only supports NPU.
 *
 * For now NPU models don't support setting topK, topP, and temperature.
 */
fun createLlmChatConfigsForNpuModel(
  defaultMaxToken: Int = DEFAULT_MAX_TOKEN,
  accelerators: List<Accelerator> = DEFAULT_ACCELERATORS,
  supportContextCompression: Boolean = true,
): List<Config> = buildList {
  add(LabelConfig(key = ConfigKeys.MAX_TOKENS, defaultValue = "$defaultMaxToken"))
  add(
    SegmentedButtonConfig(
      key = ConfigKeys.ACCELERATOR,
      defaultValue = accelerators[0].label,
      options = accelerators.map { it.label },
    )
  )
  if (supportContextCompression && Config.isContextCompactEnabled()) {
    add(createAutoContextCompactConfig())
  }
}

private fun createAutoContextCompactConfig(): Config =
  BooleanSwitchConfig(
    key = ConfigKeys.ENABLE_AUTO_CONTEXT_COMPACT,
    defaultValue = false,
    needReinitialization = false,
    descriptionRes = R.string.config_desc_enable_context_compression,
  )

fun getConfigValueString(value: Any, config: Config): String {
  var strNewValue = "$value"
  if (config.valueType == ValueType.FLOAT) {
    strNewValue = "%.2f".format(value)
  }
  return strNewValue
}
