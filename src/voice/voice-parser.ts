import type {
  AgendaKindValue,
  AgendaPriorityValue,
  AgendaScopeValue,
} from '../agenda/dto/agenda-event.dto.js';
import type { TaskPriorityValue } from '../tasks/dto/task-board.dto.js';

export type VoiceCommandMode = 'auto' | 'task' | 'agenda';
export type VoiceCommandIntent = 'task' | 'agenda';

export interface ParsedVoiceCommand {
  intent: VoiceCommandIntent;
  title: string;
  transcript: string;
  starts_at: string | null;
  ends_at: string | null;
  due_at: string | null;
  duration_minutes: number;
  agenda_kind: AgendaKindValue;
  agenda_priority: AgendaPriorityValue;
  agenda_scope: AgendaScopeValue;
  task_priority: TaskPriorityValue;
  confidence: 'high' | 'medium' | 'low';
  warnings: string[];
}

export interface ParseVoiceOptions {
  mode?: VoiceCommandMode;
  now?: Date;
}

const SAO_PAULO_OFFSET = '-03:00';
const SAO_PAULO_TIMEZONE = 'America/Sao_Paulo';

const WEEKDAYS: Record<string, number> = {
  domingo: 0,
  segunda: 1,
  terca: 2,
  terça: 2,
  quarta: 3,
  quinta: 4,
  sexta: 5,
  sabado: 6,
  sábado: 6,
};

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Obtém ano, mês (1-12), dia (1-31), hora e minuto no fuso America/Sao_Paulo. */
function getSaoPauloParts(date: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number;
} {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: SAO_PAULO_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(date);
  const map = new Map(parts.map((part) => [part.type, part.value]));
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  return {
    year: Number(map.get('year') ?? 2026),
    month: Number(map.get('month') ?? 1),
    day: Number(map.get('day') ?? 1),
    hour: Number(map.get('hour') ?? 0),
    minute: Number(map.get('minute') ?? 0),
    weekday: weekdayMap[map.get('weekday') ?? 'Sun'] ?? 0,
  };
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function makeSaoPauloDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): Date {
  const iso = `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:00${SAO_PAULO_OFFSET}`;
  return new Date(iso);
}

function addDays(
  base: { year: number; month: number; day: number },
  days: number,
): { year: number; month: number; day: number } {
  const ref = new Date(Date.UTC(base.year, base.month - 1, base.day + days));
  return {
    year: ref.getUTCFullYear(),
    month: ref.getUTCMonth() + 1,
    day: ref.getUTCDate(),
  };
}

function cleanTitle(raw: string): string {
  let title = raw
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.;:!?-]+|[\s,.;:!?-]+$/g, '')
    .trim();

  const prefixes = [
    /^(?:por favor\s+)?(?:cria(?:r)?|adiciona(?:r)?|coloca(?:r)?|bota(?:r)?|anota(?:r)?|registra(?:r)?)\s+(?:uma\s+)?nova\s+tarefa(?:\s+(?:de|para|sobre|chamada|:))?\s*/i,
    /^(?:por favor\s+)?(?:cria(?:r)?|adiciona(?:r)?|coloca(?:r)?|bota(?:r)?|anota(?:r)?|registra(?:r)?)\s+(?:uma\s+)?tarefa(?:\s+(?:de|para|sobre|chamada|:))?\s*/i,
    /^(?:nova\s+)?tarefa(?:\s+(?:de|para|sobre|:))?\s*/i,
    /^(?:por favor\s+)?(?:agend(?:a|ar)|marc(?:a|ar)|cria(?:r)?|adiciona(?:r)?|registra(?:r)?)\s+(?:um\s+)?novo\s+agendamento(?:\s+(?:de|para|com|sobre|:))?\s*/i,
    /^(?:por favor\s+)?(?:agend(?:a|ar)|marc(?:a|ar)|cria(?:r)?|adiciona(?:r)?|registra(?:r)?)\s+(?:um\s+)?agendamento(?:\s+(?:de|para|com|sobre|:))?\s*/i,
    /^(?:por favor\s+)?(?:agend(?:a|ar)|marc(?:a|ar))\s+(?:uma\s+|um\s+)?/i,
    /^(?:novo\s+)?agendamento(?:\s+(?:de|para|com|sobre|:))?\s*/i,
    /^(?:me\s+)?lembr(?:a|ar|e)(?:\s+de)?\s+/i,
  ];

  for (const regex of prefixes) {
    title = title.replace(regex, '');
  }

  // Remove conectores órfãos nas pontas
  title = title
    .replace(
      /^(?:de|do|da|dos|das|para|pra|pro|com|no|na|em|sobre|às|as)(?=\s)/iu,
      '',
    )
    .replace(
      /\s+(?:de|do|da|dos|das|para|pra|pro|com|no|na|em|às|as|e)$/iu,
      '',
    )
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,.;:!?-]+|[\s,.;:!?-]+$/g, '')
    .trim();

  if (!title) {
    return '';
  }

  return title.charAt(0).toUpperCase() + title.slice(1);
}

/**
 * Converte uma frase falada em português (pt-BR) em rascunho estruturado de
 * tarefa ou agendamento, usando sempre o fuso `America/Sao_Paulo`.
 */
export function parseVoiceCommand(
  rawTranscript: string,
  options: ParseVoiceOptions = {},
): ParsedVoiceCommand {
  const transcript = rawTranscript.trim();
  const mode: VoiceCommandMode = options.mode ?? 'auto';
  const now = options.now ?? new Date();
  const spNow = getSaoPauloParts(now);
  const warnings: string[] = [];

  let working = transcript;
  const normalized = stripAccents(transcript.toLowerCase());

  // 1) Duração
  let durationMinutes = 30;
  let durationMatched = false;

  working = working.replace(
    /\bpor\s+meia\s+hora\b/i,
    () => {
      durationMinutes = 30;
      durationMatched = true;
      return ' ';
    },
  );
  if (!durationMatched) {
    working = working.replace(
      /\bpor\s+(\d+(?:[.,]\d+)?)\s*(horas?|h|minutos?|min)\b/i,
      (_match, amountRaw: string, unitRaw: string) => {
        const amount = Number(amountRaw.replace(',', '.'));
        const isHour = /^h/i.test(unitRaw);
        const minutes = Math.round(isHour ? amount * 60 : amount);
        if (minutes > 0 && minutes <= 12 * 60) {
          durationMinutes = minutes;
          durationMatched = true;
        }
        return ' ';
      },
    );
  }

  // 2) Escopo da agenda (pessoal vs geral)
  let agendaScope: AgendaScopeValue = 'GENERAL';
  if (/\b(?:minha\s+agenda|agenda\s+pessoal|pessoal)\b/.test(normalized)) {
    agendaScope = 'PERSONAL';
    working = working.replace(
      /\b(?:na\s+minha\s+agenda(?:\s+pessoal)?|na\s+agenda\s+pessoal|pessoal)\b/gi,
      ' ',
    );
  }

  // 3) Prioridade
  let agendaPriority: AgendaPriorityValue = 'NORMAL';
  let taskPriority: TaskPriorityValue = 'NORMAL';
  if (/\burgente\b/.test(normalized)) {
    agendaPriority = 'URGENTE';
    taskPriority = 'URGENTE';
    working = working.replace(
      /\b(?:com\s+)?prioridade\s+urgente\b|\burgente\b/gi,
      ' ',
    );
  } else if (/\b(?:prioridade\s+alta|alta\s+prioridade|importante)\b/.test(normalized)) {
    agendaPriority = 'ATENCAO';
    taskPriority = 'ALTA';
    working = working.replace(
      /\b(?:com\s+)?(?:prioridade\s+alta|alta\s+prioridade|importante)\b/gi,
      ' ',
    );
  } else if (/\b(?:prioridade\s+baixa|baixa\s+prioridade)\b/.test(normalized)) {
    agendaPriority = 'NORMAL';
    taskPriority = 'BAIXA';
    working = working.replace(
      /\b(?:com\s+)?(?:prioridade\s+baixa|baixa\s+prioridade)\b/gi,
      ' ',
    );
  } else if (/\b(?:atencao|prioridade\s+media|media\s+prioridade)\b/.test(normalized)) {
    agendaPriority = 'ATENCAO';
    taskPriority = 'NORMAL';
    working = working.replace(
      /\b(?:com\s+)?(?:atenção|atencao|prioridade\s+m[eé]dia|m[eé]dia\s+prioridade)\b/gi,
      ' ',
    );
  }

  // 4) Data
  let dateTarget: { year: number; month: number; day: number } | null = null;
  let hasExplicitDate = false;

  // DD/MM/AAAA ou DD/MM
  working = working.replace(
    /\b(?:no\s+dia\s+|dia\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/i,
    (match, dRaw: string, mRaw: string, yRaw?: string) => {
      const day = Number(dRaw);
      const month = Number(mRaw);
      let year = yRaw ? Number(yRaw) : spNow.year;
      if (year < 100) year += 2000;
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        if (!yRaw && (month < spNow.month || (month === spNow.month && day < spNow.day))) {
          year += 1;
        }
        dateTarget = { year, month, day };
        hasExplicitDate = true;
        return ' ';
      }
      return match;
    },
  );

  // Depois de amanhã
  if (!hasExplicitDate) {
    working = working.replace(
      /(?<![\p{L}\p{N}])depois\s+de\s+amanh[ãa](?![\p{L}\p{N}])/iu,
      () => {
        dateTarget = addDays(spNow, 2);
        hasExplicitDate = true;
        return ' ';
      },
    );
  }

  // Amanhã
  if (!hasExplicitDate) {
    working = working.replace(
      /(?<![\p{L}\p{N}])amanh[ãa](?![\p{L}\p{N}])/iu,
      () => {
        dateTarget = addDays(spNow, 1);
        hasExplicitDate = true;
        return ' ';
      },
    );
  }

  // Hoje
  if (!hasExplicitDate) {
    working = working.replace(/\bhoje\b/i, () => {
      dateTarget = { year: spNow.year, month: spNow.month, day: spNow.day };
      hasExplicitDate = true;
      return ' ';
    });
  }

  // Dias da semana (ex.: segunda, próxima terça-feira, na sexta)
  if (!hasExplicitDate) {
    const weekdayMatch = working.match(
      /\b(?:(?:na|no|nesta|neste|pr[oó]xima|pr[oó]ximo)\s+)?(domingo|segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado)(?:-feira)?\b/i,
    );
    if (weekdayMatch) {
      const key = stripAccents(weekdayMatch[1].toLowerCase());
      const targetDay = WEEKDAYS[key];
      if (targetDay !== undefined) {
        let delta = (targetDay - spNow.weekday + 7) % 7;
        if (delta === 0) delta = 7;
        dateTarget = addDays(spNow, delta);
        hasExplicitDate = true;
        working = working.replace(weekdayMatch[0], ' ');
      }
    }
  }

  // Dia DD
  if (!hasExplicitDate) {
    working = working.replace(/\b(?:no\s+)?dia\s+(\d{1,2})\b/i, (match, dRaw: string) => {
      const day = Number(dRaw);
      if (day >= 1 && day <= 31) {
        let year = spNow.year;
        let month = spNow.month;
        if (day < spNow.day) {
          month += 1;
          if (month > 12) {
            month = 1;
            year += 1;
          }
        }
        dateTarget = { year, month, day };
        hasExplicitDate = true;
        return ' ';
      }
      return match;
    });
  }

  // 5) Hora
  let hour: number | null = null;
  let minute = 0;
  let hasExplicitTime = false;

  // meio-dia / meia-noite
  working = working.replace(/\b(?:ao\s+)?meio[-\s]?dia\b/i, () => {
    hour = 12;
    minute = 0;
    hasExplicitTime = true;
    return ' ';
  });

  if (!hasExplicitTime) {
    working = working.replace(
      /(?<![\p{L}\p{N}])(?:[àa]s\s+)?(\d{1,2}):(\d{2})(?:\s*(?:hrs?|horas?|h))?(?![\p{L}\p{N}])/iu,
      (match, hRaw: string, mRaw: string) => {
        const h = Number(hRaw);
        const m = Number(mRaw);
        if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
          hour = h;
          minute = m;
          hasExplicitTime = true;
          return ' ';
        }
        return match;
      },
    );
  }

  if (!hasExplicitTime) {
    working = working.replace(
      /(?<![\p{L}\p{N}])(?:[àa]s\s+)?(\d{1,2})h(\d{2})?(?![\p{L}\p{N}])/iu,
      (match, hRaw: string, mRaw?: string) => {
        const h = Number(hRaw);
        const m = mRaw ? Number(mRaw) : 0;
        if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
          hour = h;
          minute = m;
          hasExplicitTime = true;
          return ' ';
        }
        return match;
      },
    );
  }

  if (!hasExplicitTime) {
    working = working.replace(
      /(?<![\p{L}\p{N}])(?:[àa]s\s+)?(\d{1,2})\s+horas?(?:\s+e\s+(\d{1,2}|meia))?(?![\p{L}\p{N}])/iu,
      (match, hRaw: string, mRaw?: string) => {
        const h = Number(hRaw);
        const m = mRaw === 'meia' ? 30 : mRaw ? Number(mRaw) : 0;
        if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
          hour = h;
          minute = m;
          hasExplicitTime = true;
          return ' ';
        }
        return match;
      },
    );
  }

  if (!hasExplicitTime) {
    working = working.replace(
      /(?<![\p{L}\p{N}])[àa]s\s+(\d{1,2})\s+d[aoe]\s+(manh[ãa]|tarde|noite)(?![\p{L}\p{N}])/iu,
      (match, hRaw: string, periodRaw: string) => {
        const rawHour = Number(hRaw);
        if (rawHour >= 1 && rawHour <= 12) {
          const period = stripAccents(periodRaw.toLowerCase());
          hour =
            (period === 'tarde' || period === 'noite') && rawHour < 12
              ? rawHour + 12
              : rawHour;
          minute = 0;
          hasExplicitTime = true;
          return ' ';
        }
        return match;
      },
    );
  }

  // Período do dia como ajuste ou fallback
  if (!hasExplicitTime) {
    if (/(?<![\p{L}\p{N}])(?:de|pela)\s+manh[ãa](?![\p{L}\p{N}])/iu.test(working)) {
      hour = 9;
      hasExplicitTime = true;
      working = working.replace(
        /(?<![\p{L}\p{N}])(?:de|pela)\s+manh[ãa](?![\p{L}\p{N}])/giu,
        ' ',
      );
    } else if (/(?<![\p{L}\p{N}])(?:[àa]|de)\s+tarde(?![\p{L}\p{N}])/iu.test(working)) {
      hour = 14;
      hasExplicitTime = true;
      working = working.replace(
        /(?<![\p{L}\p{N}])(?:[àa]|de)\s+tarde(?![\p{L}\p{N}])/giu,
        ' ',
      );
    } else if (/(?<![\p{L}\p{N}])(?:[àa]|de)\s+noite(?![\p{L}\p{N}])/iu.test(working)) {
      hour = 19;
      hasExplicitTime = true;
      working = working.replace(
        /(?<![\p{L}\p{N}])(?:[àa]|de)\s+noite(?![\p{L}\p{N}])/giu,
        ' ',
      );
    }
  } else if (hour !== null && hour >= 1 && hour <= 11) {
    if (
      /(?<![\p{L}\p{N}])(?:da|de|[àa])\s+(?:tarde|noite)(?![\p{L}\p{N}])/iu.test(
        working,
      )
    ) {
      hour = hour + 12;
      working = working.replace(
        /(?<![\p{L}\p{N}])(?:da|de|[àa])\s+(?:tarde|noite)(?![\p{L}\p{N}])/giu,
        ' ',
      );
    } else if (/(?<![\p{L}\p{N}])da\s+manh[ãa](?![\p{L}\p{N}])/iu.test(working)) {
      working = working.replace(
        /(?<![\p{L}\p{N}])da\s+manh[ãa](?![\p{L}\p{N}])/giu,
        ' ',
      );
    }
  }

  // 6) Tipo da agenda
  let agendaKind: AgendaKindValue = 'EVENTO';
  if (/\b(?:ligar|ligacao|telefonar|whatsapp|contato|retornar\s+contato|call|chamar)\b/.test(normalized)) {
    agendaKind = 'CONTATO';
  } else if (/\b(?:suporte|chamado|atendimento|ticket|manutencao)\b/.test(normalized)) {
    agendaKind = 'SUPORTE';
  } else if (/\b(?:lembrete|lembrar|me\s+lembra)\b/.test(normalized)) {
    agendaKind = 'LEMBRETE';
  }

  // 7) Intenção (tarefa vs agendamento)
  const explicitTaskKeyword =
    /\b(?:tarefa|to[-\s]?do|checklist|pendencia)\b/.test(normalized);
  const explicitAgendaKeyword =
    /\b(?:agendar|agendamento|marcar|reuniao|consulta|encontro|call|visita|compromisso)\b/.test(
      normalized,
    );

  let intent: VoiceCommandIntent;
  if (mode === 'task' || mode === 'agenda') {
    intent = mode;
  } else if (explicitTaskKeyword && !explicitAgendaKeyword) {
    intent = 'task';
  } else if (explicitAgendaKeyword || hasExplicitTime) {
    intent = 'agenda';
  } else if (agendaKind === 'LEMBRETE' && !explicitTaskKeyword) {
    intent = 'agenda';
  } else {
    intent = 'task';
  }

  // 8) Montagem das datas ISO
  let startsAt: string | null = null;
  let endsAt: string | null = null;
  let dueAt: string | null = null;

  if (intent === 'agenda') {
    let chosenDate = dateTarget ?? {
      year: spNow.year,
      month: spNow.month,
      day: spNow.day,
    };
    let chosenHour: number;
    let chosenMinute: number;

    if (!hasExplicitTime) {
      const earliest = new Date(now.getTime() + 30 * 60_000);
      const spEarliest = getSaoPauloParts(earliest);
      chosenHour = spEarliest.hour;
      chosenMinute = spEarliest.minute;

      if (!hasExplicitDate) {
        chosenDate = {
          year: spEarliest.year,
          month: spEarliest.month,
          day: spEarliest.day,
        };
        warnings.push(
          'Data e horário não identificados — sugerimos o próximo horário disponível.',
        );
      } else {
        const isToday =
          chosenDate.year === spNow.year &&
          chosenDate.month === spNow.month &&
          chosenDate.day === spNow.day;
        if (isToday && spEarliest.day !== spNow.day) {
          chosenDate = {
            year: spEarliest.year,
            month: spEarliest.month,
            day: spEarliest.day,
          };
        }
        const hh = String(chosenHour).padStart(2, '0');
        const mm = String(chosenMinute).padStart(2, '0');
        warnings.push(`Horário não informado — usamos ${hh}:${mm}.`);
      }
    } else {
      chosenHour = hour!;
      chosenMinute = minute;

      if (!hasExplicitDate) {
        warnings.push('Data não informada — usamos hoje.');
      }
    }

    const start = makeSaoPauloDate(
      chosenDate.year,
      chosenDate.month,
      chosenDate.day,
      chosenHour,
      chosenMinute,
    );
    const end = new Date(start.getTime() + durationMinutes * 60_000);
    startsAt = start.toISOString();
    endsAt = end.toISOString();
  } else if (hasExplicitDate && dateTarget) {
    const dueHour = hour ?? 18;
    const dueMinute = hour !== null ? minute : 0;
    dueAt = makeSaoPauloDate(
      dateTarget.year,
      dateTarget.month,
      dateTarget.day,
      dueHour,
      dueMinute,
    ).toISOString();
  }

  const title =
    cleanTitle(working) ||
    cleanTitle(transcript) ||
    (intent === 'agenda' ? 'Novo agendamento por voz' : 'Nova tarefa por voz');

  if (!cleanTitle(working)) {
    warnings.push('Revise o título antes de salvar.');
  }

  let confidence: 'high' | 'medium' | 'low' = 'high';
  if (warnings.length >= 2 || title.length < 3) {
    confidence = 'low';
  } else if (warnings.length === 1) {
    confidence = 'medium';
  }

  return {
    intent,
    title,
    transcript,
    starts_at: startsAt,
    ends_at: endsAt,
    due_at: dueAt,
    duration_minutes: durationMinutes,
    agenda_kind: agendaKind,
    agenda_priority: agendaPriority,
    agenda_scope: agendaScope,
    task_priority: taskPriority,
    confidence,
    warnings,
  };
}
