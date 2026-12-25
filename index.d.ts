export type Candle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
};

export type IndicatorWindow = 1 | 2;

export type IndicatorParams = Record<string, string | number | boolean | null | undefined>;

export type IndicatorParamDef = {
  key: string;
  type?: 'number' | 'boolean' | 'enum' | 'color' | 'string';
  label?: string;
  default?: any;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  options?: any[];
};

export type AlgocdkIndicator = {
  name: string;
  description?: string;
  version?: string;
  window?: IndicatorWindow;
  color?: string;
  lineWidth?: number;
  defaultParams?: IndicatorParams;
  params?: IndicatorParamDef[];
  paramLabels?: Record<string, string>;
  paramMeta?: Record<string, any>;
  calculate(data: Candle[], params: IndicatorParams): Array<number | null> | { data?: Array<number | null>; values?: Array<number | null>; [key: string]: any };
  draw?: (ctx: any, values: Array<number | null>, leftPad: number, candleSpacing: number, yFn: (v: number) => number, params: IndicatorParams, startIndex: number) => void;
  getSignalAt?: (candles: Candle[], index: number, params: IndicatorParams) => any;
  onTradeResult?: (result: any, params: IndicatorParams) => void;
};

export type SdkCalculateContext = {
  candles: Candle[];
  data: Candle[];
  params: IndicatorParams;
  lib: typeof ta;
  ta: typeof ta;
  helpers: { close: number[]; ohlcv: { open: number[]; high: number[]; low: number[]; close: number[]; volume: number[]; time: number[] } };
};

export type SdkIndicatorDefinition = Omit<AlgocdkIndicator, 'calculate'> & {
  calculate(ctx: SdkCalculateContext): Array<number | null> | { values?: Array<number | null>; main?: Array<number | null>; series?: Record<string, any>; [key: string]: any };
};

export declare function defineIndicator(def: SdkIndicatorDefinition): SdkIndicatorDefinition & { apiVersion: 1; validateParams(input?: IndicatorParams): { params: IndicatorParams; errors: string[] } };
export declare function numberParam(def: IndicatorParamDef): IndicatorParamDef;
export declare function boolParam(def: IndicatorParamDef): IndicatorParamDef;
export declare function enumParam(def: IndicatorParamDef): IndicatorParamDef;
export declare function colorParam(def: IndicatorParamDef): IndicatorParamDef;
export declare function normalizeParams(paramDefs: IndicatorParamDef[] | undefined, input?: IndicatorParams): { params: IndicatorParams; errors: string[] };

export declare const ta: {
  sma(values: number[], period: number): Array<number | null>;
  ema(values: number[], period: number): Array<number | null>;
  stddev(values: number[], period: number): Array<number | null>;
  rsi(values: number[], period?: number): Array<number | null>;
  macd(values: number[], fast?: number, slow?: number, signal?: number): { macd: Array<number | null>; signal: Array<number | null>; histogram: Array<number | null> };
  atr(candles: Candle[], period?: number): Array<number | null>;
  bollinger(values: number[], period?: number, mult?: number): { middle: Array<number | null>; upper: Array<number | null>; lower: Array<number | null> };
  highest(values: number[], period: number): Array<number | null>;
  lowest(values: number[], period: number): Array<number | null>;
  closes(candles: Candle[]): number[];
  ohlcv(candles: Candle[]): { open: number[]; high: number[]; low: number[]; close: number[]; volume: number[]; time: number[] };
  crossover(a: Array<number | null>, b: Array<number | null>): boolean[];
  crossunder(a: Array<number | null>, b: Array<number | null>): boolean[];
  alignSeries(values: any[], length: number, fill?: any): any[];
};

export declare function toAlgocdkIndicator(def: SdkIndicatorDefinition | AlgocdkIndicator): AlgocdkIndicator;
export declare function toWorkerSource(def: SdkIndicatorDefinition | AlgocdkIndicator): string;
export declare function runHistorical(def: SdkIndicatorDefinition | AlgocdkIndicator, candles: Candle[], params?: IndicatorParams): { indicator: { name: string; version?: string }; candles: number; output: Array<number | null> };
export declare function runStreaming(def: SdkIndicatorDefinition | AlgocdkIndicator, candles: Candle[], params?: IndicatorParams): { indicator: { name: string; version?: string }; candles: number; output: Array<number | null> };

declare const _default: {
  defineIndicator: typeof defineIndicator;
  ta: typeof ta;
  toAlgocdkIndicator: typeof toAlgocdkIndicator;
  toWorkerSource: typeof toWorkerSource;
};
export default _default;
