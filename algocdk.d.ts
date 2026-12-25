/** A single OHLCV candle as provided by Algocdk chart data. */
export type Candle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
};

/** 1 = overlay on main chart, 2 = separate indicator pane. */
export type IndicatorWindow = 1 | 2;

export type IndicatorParams = Record<string, string | number | boolean | null | undefined>;

export type ParamMeta = {
  min?: number;
  max?: number;
  step?: number;
  options?: Array<string | number | boolean>;
  type?: 'number' | 'boolean' | 'enum' | 'color' | 'string';
};

/**
 * Algocdk custom indicator contract (pure JS).
 * This is the object Algocdk loads and executes: `indicator.calculate(data, params)`.
 */
export interface AlgocdkIndicator {
  /** Display name shown in Algocdk. */
  name: string;
  /** Optional description. */
  description?: string;
  /** Semantic version (e.g. "1.0.0"). */
  version?: string;
  /** 1 = draw on main price chart, 2 = draw in separate pane. */
  window?: IndicatorWindow;
  /** Line/color hint for simple renderers. */
  color?: string;
  /** Line width hint. */
  lineWidth?: number;
  /** Default parameter values. */
  defaultParams?: IndicatorParams;
  /** Optional UI labels for params. */
  paramLabels?: Record<string, string>;
  /** Optional UI metadata for params. */
  paramMeta?: Record<string, ParamMeta>;

  /**
   * Calculate indicator values.
   * @param data Chart candles.
   * @param params Merged defaults + user params.
   * @returns Array aligned to `data.length`; use `null` for warmup bars.
   */
  calculate(data: Candle[], params: IndicatorParams): Array<number | null>;

  /** Optional custom draw hook (Algocdk chart). */
  draw?: (
    ctx: CanvasRenderingContext2D,
    values: Array<number | null>,
    leftPad: number,
    candleSpacing: number,
    yFn: (value: number) => number,
    params: IndicatorParams,
    startIndex: number
  ) => void;

  /** Optional trading signal hook. */
  getSignalAt?: (candles: Candle[], index: number, params: IndicatorParams) => any;

  /** Optional trade result callback. */
  onTradeResult?: (result: any, params: IndicatorParams) => void;
}

export type IndicatorDefinition = AlgocdkIndicator;
export default AlgocdkIndicator;
