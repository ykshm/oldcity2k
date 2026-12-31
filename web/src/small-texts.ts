// The Japanese texts of the weather and of the version of the page.

export const WEATHER_NOW = '今の天気: ';
/** By `Engine.weather()`. docs/web-port/stage7-small.md has the names of the upstream game beside them. */
export const WEATHER = ['寒い', '晴れ', '暑い', '霧', '肌寒い', '曇り', '雪', '雨', '強い風', '吹雪', 'ハリケーン', '竜巻'];

export const version = (commit: string, time: string): string => `このページの版: ${commit || '不明'}(${time} UTC に作成)`;
