import { addDays } from '../lib/dates.js'

const READINESS_ANSWERS = Object.freeze(['ready', 'not_yet', 'unsure'])
const NEED_ANSWERS = Object.freeze(['ready', 'not_needed_now', 'unsure'])
const THINNING_ANSWERS = Object.freeze(['ready', 'not_needed_now', 'not_applicable', 'unsure'])
const COVER_ANSWERS = Object.freeze(['ready', 'not_applicable', 'unsure'])

const RETRY_DAYS = { basil: 2, microgreens: 1, tomato: 2, radish: 2 }

function observation(id, question, explanation) {
  return { id, kind: 'observation', question, explanation, answers: READINESS_ANSWERS }
}

function actionNeed(question, explanation) {
  return { id: 'need', kind: 'action_needed', question, explanation, answers: NEED_ANSWERS }
}

function thinningNeed(question, explanation) {
  return {
    ...actionNeed(question, explanation),
    answers: THINNING_ANSWERS,
    answerLabels: {
      not_needed_now: 'Пока рано решать, проверим позже',
      not_applicable: 'Прореживание не требуется для этой посадки',
    },
    canRecheckAfterSkip: true,
  }
}

function coverCheck() {
  return {
    id: 'cover',
    kind: 'action_needed',
    question: 'Есть ли укрытие, которое нужно снять?',
    explanation: 'Проверь, есть ли на ёмкости крышка или плёнка. Укрытие снимают после появления всходов. Если укрытия нет, снимать нечего.',
    answers: COVER_ANSWERS,
    // This prerequisite applies to the action, so missing cover can still be reported.
    readyRequires: { stepId: 'sprouts', questionId: 'emergence', answer: 'ready' },
  }
}

// Keys are the existing crop and plan step IDs. A check never marks an action complete.
export const GROWTH_CHECKS = {
  basil: {
    sprouts: {
      kind: 'observation',
      questions: [observation(
        'emergence', 'Появились первые зелёные ростки?',
        'Осмотри поверхность грунта. Ищи зелёные стебельки или первые семядольные листочки.',
      )],
    },
    lid: {
      kind: 'action',
      questions: [coverCheck()],
    },
    leaves: {
      kind: 'observation',
      questions: [observation(
        'true_leaves', 'Появились настоящие листья?',
        'Посмотри, появились ли над первой парой семядолей новые листочки, похожие по форме на листья базилика.',
      )],
    },
    thin: {
      kind: 'action',
      questions: [thinningNeed(
        'Ростки растут слишком близко друг к другу?',
        'Посмотри, хватает ли места между соседними ростками. При тесном расположении может понадобиться прореживание.',
      )],
    },
    pinch: {
      kind: 'action',
      questions: [observation(
        'readiness', 'Базилик уже достаточно развит для прищипывания?',
        'Проверь, окрепло ли растение и есть ли у него несколько пар настоящих листьев.',
      )],
    },
    harvest: {
      kind: 'action',
      questions: [observation(
        'readiness', 'Есть достаточно развитые листья для первого сбора?',
        'Посмотри, можно ли собрать часть развитых листьев, оставив на растении остальные листья и точки роста.',
      )],
    },
  },
  microgreens: {
    sprouts: {
      kind: 'action',
      questions: [
        observation(
          'emergence', 'Появились ростки микрозелени?',
          'Осмотри грунт, субстрат или коврик и проверь, видны ли над ним первые ростки.',
        ),
        coverCheck(),
      ],
    },
    turn: {
      kind: 'action',
      questions: [actionNeed(
        'Ростки заметно наклоняются к источнику света?',
        'Сравни стороны контейнера. Если ростки тянутся к свету с одной стороны, контейнер можно повернуть.',
      )],
    },
    harvest: {
      kind: 'action',
      questions: [observation(
        'readiness', 'Микрозелень достигла подходящей стадии срезки?',
        'Осмотри ростки и сравни их с признаками готовности для выбранного вида.',
      )],
    },
  },
  tomato: {
    sprouts: {
      kind: 'action',
      questions: [
        observation(
          'emergence', 'Появились всходы томата?',
          'Посмотри, видны ли над грунтом стебельки или раскрывающиеся семядольные листочки.',
        ),
        coverCheck(),
      ],
    },
    leaves: {
      kind: 'observation',
      questions: [observation(
        'true_leaves', 'Появились настоящие листья?',
        'Ищи новые листья выше первой пары узких гладких семядолей. У настоящих листьев томата края обычно зубчатые или рассечённые.',
      )],
    },
    thin: {
      kind: 'action',
      questions: [thinningNeed(
        'Росткам томата тесно?',
        'Посмотри, хватает ли места между ростками. Если места достаточно, прореживание сейчас не нужно.',
      )],
    },
    stake: {
      kind: 'action',
      questions: [actionNeed(
        'Стеблю томата нужна опора?',
        'Проверь, наклоняется ли стебель и держится ли он под весом растения.',
      )],
    },
    flowers: {
      kind: 'action',
      questions: [
        observation(
          'flowering', 'Появились цветы томата?',
          'Ищи раскрытые жёлтые цветки. Их появление подтверждает цветение. Помощь с опылением — отдельное действие, если она понадобится.',
        ),
        {
          id: 'pollination_need',
          kind: 'action_needed',
          question: 'Хочешь помочь опылению цветков томата?',
          explanation: 'Томаты способны к самоопылению. При выращивании в помещении осторожное встряхивание цветущих веточек иногда помогает переносу пыльцы, но такая помощь необязательна.',
          answers: NEED_ANSWERS,
          answerLabels: {
            ready: 'Да, покажи, как это сделать',
            not_needed_now: 'Сейчас не требуется',
            unsure: 'Не уверена',
          },
          confirmedLabel: 'Помощь с опылением выбрана',
          requires: { stepId: 'flowers', questionId: 'flowering', answer: 'ready' },
          waitingLabel: 'Ожидает подтверждения цветения',
        },
      ],
    },
    harvest: {
      kind: 'action',
      questions: [observation(
        'readiness', 'Есть зрелые плоды, готовые к сбору?',
        'Сравни цвет плодов с характерным цветом зрелого сорта и осмотри состояние плодов.',
      )],
    },
  },
  radish: {
    sprouts: {
      kind: 'action',
      questions: [
        observation(
          'emergence', 'Появились всходы редиса?',
          'Осмотри поверхность грунта. Ищи первые стебельки и пару семядольных листочков.',
        ),
        coverCheck(),
      ],
    },
    thin: {
      kind: 'action',
      questions: [thinningNeed(
        'Росткам редиса тесно?',
        'Сравни расстояние между ростками с рекомендациями на упаковке для выбранного сорта.',
      )],
    },
    soil: {
      kind: 'action',
      questions: [actionNeed(
        'Ростки неустойчивы или грунт размыло?',
        'Осмотри грунт вокруг основания ростков. Видимая верхушка корнеплода сама по себе не требует подсыпки.',
      )],
    },
    harvest: {
      kind: 'action',
      questions: [observation(
        'readiness', 'Корнеплоды достигли подходящего для сорта размера?',
        'Сравни видимую часть корнеплода с ожидаемым размером для выбранного сорта.',
      )],
    },
  },
}

// Returns a suggested date. An unsure answer leaves the check available on the same day.
export function getNextGrowthCheckDate(cropId, answer, checkedOn) {
  if (!Object.hasOwn(RETRY_DAYS, cropId)) {
    throw new RangeError(`Unknown growth check crop: ${cropId}`)
  }
  if (
    typeof checkedOn !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(checkedOn) ||
    addDays(checkedOn, 0) !== checkedOn
  ) {
    throw new RangeError('Expected a local calendar date in YYYY-MM-DD format')
  }

  switch (answer) {
    case 'not_yet':
    case 'not_needed_now':
      return addDays(checkedOn, RETRY_DAYS[cropId])
    case 'unsure':
      return checkedOn
    case 'ready':
    case 'not_applicable':
      return null
    default:
      throw new RangeError(`Unknown growth check answer: ${answer}`)
  }
}
