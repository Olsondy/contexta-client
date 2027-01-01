import type { RelatedVocabularyItem } from '@/domain/related-vocabulary'
import type { WordbookId } from '@/domain/wordbooks'
import type { LearningQuestion } from '@/types/session'

export type WordFrequencyLevel = 'high' | 'medium' | 'low'

export interface LearningTextSegment {
  type: 'text' | 'target'
  text: string
}

export interface LearningBilingualContext {
  segments: LearningTextSegment[]
  translationZh: string
  /** Frozen audio identity; missing in legacy content means no audio. */
  audioAssetId?: string | null
}

export interface LearningEvidence {
  quote: string
  explanationZh: string
}

export interface LearningSingleChoiceQuestion {
  questionType: 'single-choice.v1'
  questionId: string
  position: number
  context: LearningBilingualContext
  prompt: { en: string, zh: string }
  options: Array<{
    optionId: string
    position: number
    text: { en: string, zh: string }
  }>
  solution: {
    answer: { optionId: string }
    explanationZh: string
    evidence: LearningEvidence[]
    optionAnalyses: Array<{ optionId: string, explanationZh: string }>
    distractorComparison: {
      distractorOptionId: string
      overviewZh: string
      correctPointZh: string
      distractorPointZh: string
      conclusionZh: string
    }
  }
}

export interface LearningTrueFalseQuestion {
  questionType: 'true-false.v1'
  questionId: string
  position: number
  context: LearningBilingualContext
  statement: { en: string, zh: string }
  solution: {
    answer: { value: boolean }
    explanationZh: string
    evidence: LearningEvidence[]
  }
}

export type LearningQuestionV1 = LearningSingleChoiceQuestion | LearningTrueFalseQuestion

export interface LearningWordTrack {
  releaseId: string
  releaseItemId?: string
  /** Order in the wordbook's release; the wordbook detail lists words by it (#134). */
  position?: number
  wordId?: string
  wordbookId: WordbookId
  word: string
  phonetics: {
    us: string
    uk: string
    usAudioAssetId?: string | null
    ukAudioAssetId?: string | null
  }
  meaning: string
  senses: Array<{
    partOfSpeech: string
    meaning: string
  }>
  relatedVocabulary: RelatedVocabularyItem[]
  examCoverage: string
  frequencyByExam?: Record<NonNullable<LearningQuestion['exam']>, WordFrequencyLevel>
  contextCount: number
  questionCompleted: number
  questionTotal: number
  question?: LearningQuestion
  /**
   * Set while the card holds only what the word list carries: its reading, related words and questions are
   * still to be read, or could not be read. Absent once the card is complete.
   */
  detail?: 'pending' | 'failed'
  learningPriority?: WordFrequencyLevel
  cardReading?: {
    audioAssetId?: string | null
    title?: { en: string, zh: string } | null
    paragraphs: Array<{
      segments: LearningTextSegment[]
      translationZh: string
    }>
  }
  questions?: LearningQuestionV1[]
  availability?: 'available' | 'revoked'
}

export function getTrackQuestions(track: LearningWordTrack): LearningQuestionV1[] {
  if (track.questions?.length)
    return track.questions.map(cloneLearningQuestion)

  return track.question ? [legacyQuestionToV1(track, track.question)] : []
}

function legacyQuestionToV1(track: LearningWordTrack, question: LearningQuestion): LearningSingleChoiceQuestion {
  return {
    questionType: 'single-choice.v1',
    questionId: `${track.wordbookId}:${track.word}:question-1`,
    position: 1,
    context: {
      segments: [
        { type: 'text', text: question.passageBefore },
        { type: 'target', text: question.highlightedText },
        { type: 'text', text: question.passageAfter },
      ],
      translationZh: question.translation,
      audioAssetId: null,
    },
    prompt: { en: question.prompt, zh: question.promptTranslation },
    options: question.choices.map((choice, index) => ({
      optionId: choice.id,
      position: index + 1,
      text: { en: choice.label, zh: choice.translation },
    })),
    solution: {
      answer: { optionId: question.choices.find(choice => choice.correct)?.id ?? '' },
      explanationZh: question.contextAnalysis,
      evidence: [],
      optionAnalyses: question.choices.map(choice => ({
        optionId: choice.id,
        explanationZh: choice.analysis,
      })),
      distractorComparison: {
        distractorOptionId: question.closestDistractorChoiceId,
        overviewZh: question.distractorComparison.overview,
        correctPointZh: question.distractorComparison.correctPoint,
        distractorPointZh: question.distractorComparison.distractorPoint,
        conclusionZh: question.distractorComparison.conclusion,
      },
    },
  }
}

export function cloneLearningQuestion<T extends LearningQuestionV1>(question: T): T
export function cloneLearningQuestion(question: LearningQuestionV1): LearningQuestionV1 {
  const context = {
    ...question.context,
    audioAssetId: question.context.audioAssetId ?? null,
    segments: question.context.segments.map(segment => ({ ...segment })),
  }
  if (question.questionType === 'true-false.v1') {
    return {
      ...question,
      context,
      statement: { ...question.statement },
      solution: {
        ...question.solution,
        answer: { ...question.solution.answer },
        evidence: question.solution.evidence.map(item => ({ ...item })),
      },
    }
  }
  return {
    ...question,
    context,
    prompt: { ...question.prompt },
    options: question.options.map(option => ({ ...option, text: { ...option.text } })),
    solution: {
      ...question.solution,
      answer: { ...question.solution.answer },
      evidence: question.solution.evidence.map(item => ({ ...item })),
      optionAnalyses: question.solution.optionAnalyses.map(item => ({ ...item })),
      distractorComparison: { ...question.solution.distractorComparison },
    },
  }
}

export const FIXTURE_CONTENT_RELEASE_ID = 'fixture-editorial-v3'

export const fixtureWordTracks: LearningWordTrack[] = [
  {
    releaseId: FIXTURE_CONTENT_RELEASE_ID,
    wordbookId: 'toefl',
    word: 'prized',
    phonetics: {
      us: '[praɪzd]',
      uk: '[praɪzd]',
    },
    meaning: '珍贵的；备受重视的',
    senses: [
      { partOfSpeech: 'adj.', meaning: '珍贵的；备受重视的' },
    ],
    relatedVocabulary: [
      { term: 'treasured', relation: 'synonym', noteZh: '被珍藏的，语气更偏情感上的珍爱。' },
      { term: 'valued', relation: 'synonym', noteZh: '受重视的，常用于描述能力或关系。' },
      { term: 'worthless', relation: 'antonym', noteZh: '毫无价值的。' },
      { term: 'prize', relation: 'derivative', noteZh: '动词意为珍视，名词意为奖项。' },
      { term: 'highly prized', relation: 'collocation', noteZh: '备受珍视的，常见于描述稀缺资源。' },
      { term: 'prized possession', relation: 'collocation', noteZh: '最珍爱的物品。' },
      { term: 'praised', relation: 'confusable', noteZh: '受到称赞的，拼写接近，意义不同。' },
    ],
    examCoverage: 'TOEFL 4 · IELTS 2',
    frequencyByExam: {
      TOEFL: 'high',
      IELTS: 'medium',
    },
    contextCount: 3,
    questionCompleted: 2,
    questionTotal: 6,
    question: {
      exam: 'TOEFL',
      source: '非官方内容',
      passageBefore: 'The library keeps several handwritten field journals in a climate-controlled room because researchers still consider them highly ',
      highlightedText: 'prized',
      passageAfter: ' records of the region\'s early plant life.',
      prompt: 'The word “prized” in the passage is closest in meaning to:',
      promptTranslation: '文中单词“prized”的含义最接近：',
      choices: [
        {
          id: 'valued',
          label: 'valued',
          translation: '受重视的；有价值的',
          analysis: '与 consider them highly prized 的价值判断一致，表示研究人员认为这些日志值得珍视。',
          correct: true,
        },
        {
          id: 'universal',
          label: 'universal',
          translation: '普遍存在的；通用的',
          analysis: '描述事物的适用范围或普遍程度，不表达研究人员是否重视这些日志。',
          correct: false,
        },
        {
          id: 'uncommon',
          label: 'uncommon',
          translation: '不常见的；少见的',
          analysis: '只描述出现频率。少见的事物不一定有价值，也不一定受到珍视。',
          correct: false,
        },
        {
          id: 'preserved',
          label: 'preserved',
          translation: '被保存的；保存完好的',
          analysis: '描述保存状态。恒温室是语境背景，但不能用“被保存”替换 prized 的价值含义。',
          correct: false,
        },
      ],
      translation: '图书馆将几本手写的野外考察日志保存在恒温恒湿室中，因为研究人员仍把它们视为记录当地早期植物生活的珍贵资料。',
      contextAnalysis: '核心线索是 researchers still consider them highly prized。句子表达的是研究人员对日志价值的判断；保存方式只是背景，不能替代目标词的含义。',
      closestDistractorChoiceId: 'uncommon',
      distractorComparison: {
        overview: 'uncommon 看起来也能形容某物“特别”或“不普通”，因此是本题最容易误选的选项，但它与 prized 判断的维度不同。',
        correctPoint: 'prized 强调“被珍惜、被认为有价值”，与正确答案 valued 对应。',
        distractorPoint: 'uncommon 只强调“不常见”，不代表某物被人重视、喜欢或认为有价值。',
        conclusion: '某物可以同时 uncommon 和 prized，但两个词不能互换；本题应根据价值判断选择 valued。',
      },
    },
  },
  {
    releaseId: FIXTURE_CONTENT_RELEASE_ID,
    wordbookId: 'ielts',
    word: 'congratulation',
    phonetics: {
      us: '[kənˌɡrætʃəˈleɪʃən]',
      uk: '[kənˌɡrætʃuˈleɪʃən]',
    },
    meaning: '祝贺；恭喜',
    senses: [
      { partOfSpeech: 'n.', meaning: '祝贺；恭喜' },
    ],
    relatedVocabulary: [
      { term: 'congratulate', relation: 'derivative', noteZh: '动词，向某人祝贺。' },
      { term: 'congratulations on', relation: 'collocation', noteZh: '就某事表示祝贺，口语中常用复数形式。' },
    ],
    examCoverage: 'TOEFL 3 · IELTS 2',
    frequencyByExam: {
      TOEFL: 'low',
      IELTS: 'high',
    },
    contextCount: 2,
    questionCompleted: 0,
    questionTotal: 5,
    question: {
      exam: 'IELTS',
      source: '非官方内容',
      passageBefore: 'After the results were independently confirmed, the committee offered its ',
      highlightedText: 'congratulations',
      passageAfter: ' to the research team.',
      prompt: 'The word “congratulations” is closest in meaning to:',
      promptTranslation: '单词“congratulations”的含义最接近：',
      choices: [
        {
          id: 'praise',
          label: 'praise',
          translation: '赞扬；称赞',
          analysis: '结果确认后，委员会对团队取得的成果表达肯定，与 congratulations 的祝贺语义最接近。',
          correct: true,
        },
        {
          id: 'guidance',
          label: 'guidance',
          translation: '指导；建议',
          analysis: 'offered guidance 在语法和搭配上成立，但表示提供建议，不是对已经取得的成果表示祝贺。',
          correct: false,
        },
        {
          id: 'warnings',
          label: 'warnings',
          translation: '警告；提醒',
          analysis: '表示提醒风险或后果，情感方向与确认研究成果后的祝贺不一致。',
          correct: false,
        },
        {
          id: 'permission',
          label: 'permission',
          translation: '许可；准许',
          analysis: '表示授权做某事，原文没有申请、批准或允许行动的语境。',
          correct: false,
        },
      ],
      translation: '结果经过独立确认后，委员会向研究团队表达了祝贺。',
      contextAnalysis: 'results were independently confirmed 说明团队已经取得并确认了成果；committee offered its congratulations 表示委员会随后表达认可和祝贺。',
      closestDistractorChoiceId: 'guidance',
      distractorComparison: {
        overview: 'guidance 能与 offered 搭配，因此读起来很顺，但是否符合搭配不是唯一判断标准，还要核对句子表达的行为目的。',
        correctPoint: 'congratulations 与 praise 都是在他人取得成果后表达肯定和赞许。',
        distractorPoint: 'guidance 是为下一步行动提供指导或建议，不表示对既有成果的祝贺。',
        conclusion: '句子强调成果确认后的态度表达，而不是提供行动建议，因此 praise 更接近。',
      },
    },
  },
  {
    releaseId: FIXTURE_CONTENT_RELEASE_ID,
    wordbookId: 'toefl',
    word: 'construction',
    phonetics: {
      us: '[kənˈstrʌkʃən]',
      uk: '[kənˈstrʌkʃən]',
    },
    meaning: '建造；结构',
    senses: [
      { partOfSpeech: 'n.', meaning: '建造；施工' },
      { partOfSpeech: 'n.', meaning: '结构；构造' },
    ],
    relatedVocabulary: [
      { term: 'construct', relation: 'derivative', noteZh: '动词，建造；构筑。' },
      { term: 'under construction', relation: 'collocation', noteZh: '正在建设中。' },
      { term: 'structure', relation: 'confusable', noteZh: '结构；构造，指组成方式而非建造过程。' },
    ],
    examCoverage: 'TOEFL 2 · IELTS 2',
    frequencyByExam: {
      TOEFL: 'medium',
      IELTS: 'low',
    },
    contextCount: 3,
    questionCompleted: 4,
    questionTotal: 4,
    question: {
      exam: 'TOEFL',
      source: '非官方内容',
      passageBefore: 'The rapid ',
      highlightedText: 'construction',
      passageAfter: ' of elevated walkways allowed visitors to cross the wetlands without disturbing the soil below.',
      prompt: 'The word “construction” in the passage is closest in meaning to:',
      promptTranslation: '文中单词“construction”的含义最接近：',
      choices: [
        {
          id: 'building',
          label: 'building',
          translation: '建造；修建过程',
          analysis: 'rapid construction of elevated walkways 描述高架步道被快速修建的过程，与 building 对应。',
          correct: true,
        },
        {
          id: 'repair',
          label: 'repair',
          translation: '修理；修复',
          analysis: '表示修复已有设施，而原文没有说明步道先损坏或正在恢复原状。',
          correct: false,
        },
        {
          id: 'destruction',
          label: 'destruction',
          translation: '破坏；毁坏',
          analysis: '与 construction 的建造方向相反，也无法解释新增步道带来的通行条件。',
          correct: false,
        },
        {
          id: 'design',
          label: 'design',
          translation: '设计；规划',
          analysis: '与建造项目相关，但只指方案或规划；原文关注的是步道实际修建后产生的结果。',
          correct: false,
        },
      ],
      translation: '高架步道的快速建造让游客可以穿过湿地，同时不扰动下方的土壤。',
      contextAnalysis: 'of elevated walkways 指出 construction 的对象，rapid 和 allowed visitors to cross 则说明句子关注修建过程及其完成后的作用，而不是维修或图纸设计。',
      closestDistractorChoiceId: 'design',
      distractorComparison: {
        overview: 'design 与 construction 都可能出现在工程语境中，是最接近的迷惑项；区别在于一个描述规划，一个描述实际建造。',
        correctPoint: 'construction 在这里强调高架步道被实际修建的过程，对应 building。',
        distractorPoint: 'design 强调方案、构思或规划，本身不表示设施已经被建造。',
        conclusion: '原文描述步道让游客得以通行这一实际结果，因此需要选择 building，而不是 design。',
      },
    },
  },
  {
    releaseId: FIXTURE_CONTENT_RELEASE_ID,
    wordbookId: 'toefl',
    word: 'prize',
    phonetics: {
      us: '[praɪz]',
      uk: '[praɪz]',
    },
    meaning: '珍视；奖项',
    senses: [
      { partOfSpeech: 'v.', meaning: '珍视；高度重视' },
      { partOfSpeech: 'n.', meaning: '奖项；奖品' },
    ],
    relatedVocabulary: [
      { term: 'reward', relation: 'synonym', noteZh: '奖励，更强调对行为的回报。' },
      { term: 'prized', relation: 'derivative', noteZh: '形容词，被珍视的。' },
      { term: 'win a prize', relation: 'collocation', noteZh: '获奖。' },
    ],
    examCoverage: 'TOEFL 4 · IELTS 2',
    frequencyByExam: {
      TOEFL: 'high',
      IELTS: 'medium',
    },
    contextCount: 3,
    questionCompleted: 1,
    questionTotal: 5,
    question: {
      exam: 'TOEFL',
      source: '非官方内容',
      passageBefore: 'The committee decided to ',
      highlightedText: 'prize',
      passageAfter: ' accuracy over speed in the final review, because a single overlooked error could undermine the whole report.',
      prompt: 'The word “prize” in the passage is closest in meaning to:',
      promptTranslation: '文中单词“prize”的含义最接近：',
      choices: [
        {
          id: 'value',
          label: 'value',
          translation: '重视；珍视',
          analysis: '委员会把准确性放在速度之前，体现的是对准确性的重视，与 prize 的语义一致。',
          correct: true,
        },
        {
          id: 'ignore',
          label: 'ignore',
          translation: '忽视；不理会',
          analysis: '忽视与“把准确性放在优先位置”的含义相反。',
          correct: false,
        },
        {
          id: 'delay',
          label: 'delay',
          translation: '推迟；拖延',
          analysis: '表示时间上的延后，没有表达重视或优先的含义。',
          correct: false,
        },
        {
          id: 'simplify',
          label: 'simplify',
          translation: '简化',
          analysis: '简化与“重视准确性”无关，原文没有降低标准的意思。',
          correct: false,
        },
      ],
      translation: '委员会决定在最终审核中把准确性放在速度之上，因为一个被忽视的错误可能影响整份报告。',
      contextAnalysis: '核心线索是 accuracy over speed：把准确性置于速度之前，说明 accuracy 被高度重视。',
      closestDistractorChoiceId: 'delay',
      distractorComparison: {
        overview: 'delay 能与 speed 产生时间联想，但句子表达的是优先级判断，不是时间安排。',
        correctPoint: 'prize 在这里表示把 accuracy 放在优先位置，对应 value。',
        distractorPoint: 'delay 只表示推迟，没有“更重视某项”的语义。',
        conclusion: '句子强调的是价值排序而非时间顺序，因此应选择 value。',
      },
    },
  },
  {
    releaseId: FIXTURE_CONTENT_RELEASE_ID,
    wordbookId: 'ielts',
    word: 'prize',
    phonetics: {
      us: '[praɪz]',
      uk: '[praɪz]',
    },
    meaning: '珍视；奖项',
    senses: [
      { partOfSpeech: 'v.', meaning: '珍视；高度重视' },
      { partOfSpeech: 'n.', meaning: '奖项；奖品' },
    ],
    relatedVocabulary: [
      { term: 'prized', relation: 'derivative', noteZh: '形容词，被珍视的。' },
      { term: 'award', relation: 'confusable', noteZh: '奖项；授予，多指正式评选后颁发。' },
    ],
    examCoverage: 'TOEFL 2 · IELTS 3',
    frequencyByExam: {
      TOEFL: 'low',
      IELTS: 'medium',
    },
    contextCount: 2,
    questionCompleted: 0,
    questionTotal: 4,
    question: {
      exam: 'IELTS',
      source: '非官方内容',
      passageBefore: 'Local farmers continue to ',
      highlightedText: 'prize',
      passageAfter: ' the traditional seed varieties, even though modern hybrids yield larger crops.',
      prompt: 'The word “prize” is closest in meaning to:',
      promptTranslation: '单词“prize”的含义最接近：',
      choices: [
        {
          id: 'treasure',
          label: 'treasure',
          translation: '珍视；珍藏',
          analysis: '农户即使面对更高产的杂交品种仍保留传统种子，说明他们对这些品种十分珍视。',
          correct: true,
        },
        {
          id: 'exchange',
          label: 'exchange',
          translation: '交换；交易',
          analysis: '原文没有买卖或交换的语境。',
          correct: false,
        },
        {
          id: 'abandon',
          label: 'abandon',
          translation: '放弃',
          analysis: '农户继续保留传统种子，与放弃相反。',
          correct: false,
        },
        {
          id: 'measure',
          label: 'measure',
          translation: '测量',
          analysis: '原文没有对种子进行测量或比较的含义。',
          correct: false,
        },
      ],
      translation: '尽管现代杂交品种产量更高，当地农户仍然珍视传统种子品种。',
      contextAnalysis: 'even though 表示让步，现代品种产量更高却没有被采纳，说明传统品种因其价值被农户保留。',
      closestDistractorChoiceId: 'exchange',
      distractorComparison: {
        overview: 'exchange 可能与农业交易语境产生联想，但句子没有市场或交换行为。',
        correctPoint: 'prize 表达农户对传统品种的价值判断，对应 treasure。',
        distractorPoint: 'exchange 需要双方或市场语境，原文只是农户的种植选择。',
        conclusion: '句子强调珍视而非交易，因此应选择 treasure。',
      },
    },
  },
]

export function getFixtureWordTrack(value: unknown): LearningWordTrack {
  return typeof value === 'string'
    ? fixtureWordTracks.find(item => item.word === value) ?? fixtureWordTracks[0]
    : fixtureWordTracks[0]
}

export function isLearningWordComplete(track: LearningWordTrack): boolean {
  return track.questionCompleted >= track.questionTotal
}

export function getTrackLearningPriority(
  track: LearningWordTrack,
  exam?: LearningQuestion['exam'],
): WordFrequencyLevel | undefined {
  return track.learningPriority
    ?? (exam ? track.frequencyByExam?.[exam] : undefined)
}

/** Listed words with the complete cards already read from the same Release put back in their place. */
export function reuseReadCards(listed: readonly LearningWordTrack[], known: readonly LearningWordTrack[]): LearningWordTrack[] {
  const identity = (track: LearningWordTrack) => `${track.releaseId}/${track.releaseItemId}`
  const read = new Map(known
    .filter(track => !track.detail && track.availability !== 'revoked')
    .map(track => [identity(track), track]))
  return listed.map((track) => {
    const card = track.detail ? read.get(identity(track)) : undefined
    return card ? { ...card, position: track.position } : track
  })
}

export function cloneLearningWordTrack(track: LearningWordTrack): LearningWordTrack {
  return {
    ...track,
    phonetics: {
      ...track.phonetics,
      ukAudioAssetId: track.phonetics.ukAudioAssetId ?? null,
      usAudioAssetId: track.phonetics.usAudioAssetId ?? null,
    },
    senses: track.senses.map(sense => ({ ...sense })),
    relatedVocabulary: track.relatedVocabulary.map(item => ({ ...item })),
    frequencyByExam: track.frequencyByExam ? { ...track.frequencyByExam } : undefined,
    question: track.question
      ? {
          ...track.question,
          choices: track.question.choices.map(choice => ({ ...choice })),
          distractorComparison: { ...track.question.distractorComparison },
        }
      : undefined,
    cardReading: track.cardReading
      ? {
          audioAssetId: track.cardReading.audioAssetId ?? null,
          title: track.cardReading.title ? { ...track.cardReading.title } : null,
          paragraphs: track.cardReading.paragraphs.map(paragraph => ({
            ...paragraph,
            segments: paragraph.segments.map(segment => ({ ...segment })),
          })),
        }
      : undefined,
    questions: track.questions?.map(cloneLearningQuestion),
  }
}
