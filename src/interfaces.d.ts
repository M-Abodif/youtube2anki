export interface Subtitle {
    time: number | string;
    nextTime?: number | string;
    text: string;
    prevText: string | null;
    nextText: string | null;
    id: string;
    startSeconds: number;
    endSeconds: number;
    title: string;
    disabled?: boolean;
    hash: string;
    mergedFrom?: Subtitle[];
    originalText?: string;
    explanation?: string;
    simpleEnglish?: string;
    expression?: string;
    expressionMeaning?: string;
    arabic?: string;
    aiSplit?: boolean | string;
    unmatched?: boolean;
}
