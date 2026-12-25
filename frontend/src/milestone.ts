export type ParsedNextStep =
  | { kind: "percent"; percent: number; percentText: string; decimals: number }
  | { kind: "value"; value: number; valueText: string; decimals: number }
  | { kind: "ratio"; percent: number; valueText: string; denominatorText: string }
  | { kind: "text"; text: string };

export type MilestoneView = {
  totalText: string;
  progressText: string;
  hasTotal: boolean;
  hasProgress: boolean;
  currentN: string | null;
  nextN: string | null;
  nextPercent: number | null;
  anchorPercent: number | null;
  progressLabel: string;
  anchorTitle: string | null;
  nextStep: ParsedNextStep;
};

const NUMBER_RE = /^(\d+(?:\.\d+)?|\.\d+)$/;
const PERCENT_RE = /^(\d+(?:\.\d+)?|\.\d+)\s*[%％]$/;
const RATIO_RE = /^(\d+(?:\.\d+)?|\.\d+)\s*\/\s*(\d+(?:\.\d+)?|\.\d+)$/;

function rawText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function normalizeNumberText(text: string): string {
  return text.startsWith(".") ? `0${text}` : text;
}

function decimalPlaces(text: string): number {
  const normalized = normalizeNumberText(text);
  const dot = normalized.indexOf(".");
  return dot < 0 ? 0 : normalized.length - dot - 1;
}

function parseScaled(text: string): { units: bigint; scale: number } {
  const normalized = normalizeNumberText(text);
  const digits = normalized.replace(".", "");
  return { units: BigInt(digits || "0"), scale: decimalPlaces(normalized) };
}

function formatScaled(units: bigint, decimals: number): string {
  const digits = units.toString().padStart(decimals + 1, "0");
  if (decimals === 0) return digits;
  return `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}`;
}

function divideRound(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) return 0n;
  const whole = numerator / denominator;
  const remainder = numerator % denominator;
  return remainder * 2n >= denominator ? whole + 1n : whole;
}

/** total × percent ÷ 100，四舍五入到 decimals 位。 */
function percentOf(totalText: string, percentText: string, decimals: number): string {
  const total = parseScaled(totalText);
  const percent = parseScaled(percentText);
  const divisor = 10n ** BigInt(total.scale + percent.scale + 2 - decimals);
  return formatScaled(divideRound(total.units * percent.units, divisor), decimals);
}

/** total × value ÷ denominator，四舍五入到 decimals 位。 */
function ratioOf(totalText: string, valueText: string, denominatorText: string, decimals: number): string | null {
  const total = parseScaled(totalText);
  const value = parseScaled(valueText);
  const denominator = parseScaled(denominatorText);
  if (denominator.units === 0n) return null;
  let numerator = total.units * value.units;
  let divisor = denominator.units;
  const shift = denominator.scale + decimals - total.scale - value.scale;
  if (shift >= 0) {
    numerator *= 10n ** BigInt(shift);
  } else {
    divisor *= 10n ** BigInt(-shift);
  }
  return formatScaled(divideRound(numerator, divisor), decimals);
}

function formatPercentNumber(value: number): string {
  if (!Number.isFinite(value)) return "";
  return Number(value.toFixed(4)).toString();
}

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, value));
}

export function parseNextStep(value: unknown): ParsedNextStep {
  const text = rawText(value);
  const percent = text.match(PERCENT_RE);
  if (percent) {
    const percentText = normalizeNumberText(percent[1]);
    const number = Number(percentText);
    if (Number.isFinite(number)) {
      return { kind: "percent", percent: number, percentText, decimals: decimalPlaces(percentText) };
    }
  }
  const ratio = text.match(RATIO_RE);
  if (ratio) {
    const valueText = normalizeNumberText(ratio[1]);
    const denominatorText = normalizeNumberText(ratio[2]);
    const denominator = Number(denominatorText);
    if (Number.isFinite(denominator) && denominator > 0) {
      const number = (Number(valueText) / denominator) * 100;
      if (Number.isFinite(number)) {
        return { kind: "ratio", percent: number, valueText, denominatorText };
      }
    }
  }
  const numeric = text.match(NUMBER_RE);
  if (numeric) {
    const valueText = normalizeNumberText(numeric[1]);
    const number = Number(valueText);
    if (Number.isFinite(number)) {
      return { kind: "value", value: number, valueText, decimals: decimalPlaces(valueText) };
    }
  }
  return { kind: "text", text };
}

export function milestoneView(totalRaw: unknown, progressRaw: unknown, nextRaw: unknown): MilestoneView {
  const totalRawText = rawText(totalRaw);
  const progressRawText = rawText(progressRaw);
  const totalText = NUMBER_RE.test(totalRawText) ? normalizeNumberText(totalRawText) : "";
  const progressText = NUMBER_RE.test(progressRawText) ? normalizeNumberText(progressRawText) : "";
  const hasTotal = totalText !== "";
  const hasProgress = progressText !== "";
  const totalNumber = hasTotal ? Number(totalText) : null;
  const nextStep = parseNextStep(nextRaw);

  const currentN =
    hasTotal && hasProgress
      ? percentOf(totalText, progressText, Math.max(decimalPlaces(totalText), decimalPlaces(progressText)))
      : null;

  let nextPercent: number | null = null;
  let nextN: string | null = null;
  if (nextStep.kind === "percent") {
    nextPercent = nextStep.percent;
    if (hasTotal) {
      nextN = percentOf(totalText, nextStep.percentText, Math.max(decimalPlaces(totalText), nextStep.decimals));
    }
  } else if (nextStep.kind === "value") {
    if (hasTotal && totalNumber !== null && totalNumber > 0) {
      nextPercent = (nextStep.value / totalNumber) * 100;
    }
    if (hasTotal) {
      nextN = formatScaled(parseScaled(nextStep.valueText).units, nextStep.decimals);
    }
  } else if (nextStep.kind === "ratio") {
    nextPercent = nextStep.percent;
    if (hasTotal) {
      nextN = ratioOf(
        totalText,
        nextStep.valueText,
        nextStep.denominatorText,
        Math.max(
          decimalPlaces(totalText),
          decimalPlaces(nextStep.valueText),
          decimalPlaces(nextStep.denominatorText),
        ),
      );
    }
  }

  const progressPercent = hasProgress ? `${progressText}%` : "";
  const progressLabel =
    currentN !== null && hasTotal && hasProgress ? `${progressPercent} (${currentN}/${totalText})` : progressPercent;
  const anchorPercent = hasProgress && nextPercent !== null ? clampPercent(nextPercent) : null;
  const anchorTitle =
    nextPercent !== null
      ? `下一步 ${formatPercentNumber(nextPercent)}%${nextN !== null && hasTotal ? `（${nextN}/${totalText}）` : ""}`
      : null;

  return {
    totalText,
    progressText,
    hasTotal,
    hasProgress,
    currentN,
    nextN,
    nextPercent,
    anchorPercent,
    progressLabel,
    anchorTitle,
    nextStep,
  };
}
