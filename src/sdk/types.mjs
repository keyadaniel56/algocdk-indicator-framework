/**
 * @typedef {{time:number,open:number,high:number,low:number,close:number,volume?:number}} Candle
 * @typedef {{name:string,description?:string,version?:string,window?:1|2,color?:string,lineWidth?:number,defaultParams?:Record<string,any>,paramLabels?:Record<string,string>,paramMeta?:Record<string,any>,plots?:Record<string,any>,calculate:(ctx:CalcContext)=>any,draw?:(...args:any[])=>void,getSignalAt?:(...args:any[])=>any,onTradeResult?:(...args:any[])=>void}} IndicatorDefinition
 * @typedef {{candles:Candle[],params:Record<string,any>,lib:any,helpers:any}} CalcContext
 */
export const SDK_VERSION = '0.1.0';
