import type { CnpjApiCnaeItem } from './cnpj-api.types.js';

interface CnaeTerminologyGroup {
  aliases: readonly string[];
  prefixes: readonly string[];
  keywords: readonly string[];
}

/**
 * Grupos terminológicos do mercado B2B brasileiro para aproximar termos
 * populares e siglas (ex.: "ti", "odonto", "saas", "solar") das divisões e
 * descrições oficiais do catálogo CNAE da Receita Federal/IBGE.
 */
const CNAE_TERMINOLOGY_GROUPS: readonly CnaeTerminologyGroup[] = [
  {
    aliases: [
      'ti',
      't.i',
      't.i.',
      'tecnologia',
      'tech',
      'informatica',
      'software',
      'saas',
      'dev',
      'desenvolvimento',
      'sistemas',
      'computacao',
      'cloud',
      'nuvem',
      'dados',
      'cyber',
      'seguranca digital',
      'app',
      'aplicativo',
      'internet',
      'web',
      'telecom',
      'suporte tecnico',
      'infraestrutura',
    ],
    prefixes: ['62', '63', '61', '951', '4651', '4751', '262'],
    keywords: [
      'computador',
      'software',
      'dados',
      'informatica',
      'internet',
      'web',
      'programas',
      'portais',
      'hospedagem',
      'suporte tecnico',
      'telecomunicacoes',
    ],
  },
  {
    aliases: [
      'saude',
      'clinica',
      'medico',
      'medicina',
      'hospital',
      'odonto',
      'odontologia',
      'dentista',
      'fisioterapia',
      'fisio',
      'farmacia',
      'drogaria',
      'estetica',
      'laboratorio',
      'psicologia',
      'nutricao',
    ],
    prefixes: ['86', '87', '4771', '4773', '21', '3250'],
    keywords: [
      'medic',
      'odontolog',
      'hospital',
      'saude',
      'farmaceutic',
      'fisioterap',
      'psicolog',
      'diagnostic',
      'laborator',
    ],
  },
  {
    aliases: [
      'construcao',
      'engenharia',
      'obra',
      'obras',
      'construtora',
      'arquitetura',
      'reforma',
      'imobiliaria',
      'imoveis',
      'empreiteira',
      'incorporadora',
    ],
    prefixes: ['41', '42', '43', '68', '711'],
    keywords: [
      'construcao',
      'edificios',
      'engenharia',
      'arquitetura',
      'imobiliari',
      'obras',
      'alvenaria',
      'terraplenagem',
    ],
  },
  {
    aliases: [
      'alimentacao',
      'restaurante',
      'bar',
      'bares',
      'lanchonete',
      'padaria',
      'confeitaria',
      'cafe',
      'cafeteria',
      'pizzaria',
      'delivery',
      'food',
      'supermercado',
      'mercado',
      'acougue',
      'hortifruti',
      'bebidas',
      'buffet',
    ],
    prefixes: [
      '56',
      '10',
      '11',
      '4711',
      '4712',
      '4721',
      '4722',
      '4723',
      '4724',
      '4729',
    ],
    keywords: [
      'aliment',
      'restaurante',
      'lanchonete',
      'padaria',
      'bebidas',
      'supermercado',
      'refeicoes',
      'buffet',
    ],
  },
  {
    aliases: [
      'marketing',
      'publicidade',
      'agencia',
      'propaganda',
      'midia',
      'design',
      'comunicacao',
      'social media',
      'trafego',
      'seo',
      'branding',
      'audiovisual',
    ],
    prefixes: ['73', '7410', '59', '60', '6319'],
    keywords: [
      'publicidade',
      'marketing',
      'propaganda',
      'design',
      'comunicacao',
      'midia',
      'pesquisa de mercado',
    ],
  },
  {
    aliases: ['juridico', 'advocacia', 'advogado', 'direito', 'cartorio'],
    prefixes: ['691'],
    keywords: ['juridic', 'advocacia', 'cartorio'],
  },
  {
    aliases: [
      'contabilidade',
      'contador',
      'contabil',
      'auditoria',
      'fiscal',
      'tributario',
      'financeiro',
      'fintech',
      'credito',
      'bpo',
      'consultoria',
    ],
    prefixes: ['692', '64', '66', '702'],
    keywords: [
      'contabil',
      'auditoria',
      'consultoria',
      'gestao empresarial',
      'financeir',
      'credito',
    ],
  },
  {
    aliases: [
      'educacao',
      'escola',
      'curso',
      'cursos',
      'faculdade',
      'ensino',
      'treinamento',
      'ead',
      'idioma',
      'idiomas',
      'autoescola',
    ],
    prefixes: ['85'],
    keywords: ['ensino', 'educacao', 'treinamento', 'curso', 'idiomas', 'escolar'],
  },
  {
    aliases: [
      'logistica',
      'transporte',
      'transportadora',
      'frete',
      'motoboy',
      'entregas',
      'armazem',
      'armazenagem',
      'mudanca',
      'frota',
      'carga',
    ],
    prefixes: ['49', '50', '51', '52', '53'],
    keywords: [
      'transporte',
      'carga',
      'armazenagem',
      'logistica',
      'entrega',
      'rodoviario',
      'frete',
    ],
  },
  {
    aliases: [
      'energia',
      'solar',
      'fotovoltaica',
      'fotovoltaico',
      'eletrica',
      'eletricista',
      'geracao',
    ],
    prefixes: ['35', '4321', '4221', '2710', '2790'],
    keywords: [
      'energia',
      'eletric',
      'solar',
      'fotovoltaic',
      'instalacao eletrica',
    ],
  },
  {
    aliases: [
      'varejo',
      'loja',
      'comercio',
      'ecommerce',
      'e-commerce',
      'atacado',
      'distribuidora',
      'roupa',
      'moda',
      'vestuario',
      'calcado',
      'moveis',
      'autopecas',
      'veiculos',
      'concessionaria',
      'oficina',
      'mecanica',
      'posto',
    ],
    prefixes: ['45', '46', '47'],
    keywords: [
      'comercio varejista',
      'comercio atacadista',
      'veiculos',
      'vestuario',
      'moveis',
      'manutencao e reparacao de veiculos',
    ],
  },
  {
    aliases: [
      'agro',
      'agronegocio',
      'fazenda',
      'pecuaria',
      'agricultura',
      'veterinaria',
      'pet',
      'petshop',
      'racao',
    ],
    prefixes: ['01', '02', '03', '75', '4789'],
    keywords: [
      'agricultur',
      'pecuari',
      'veterinari',
      'animais',
      'cultivo',
      'lavoura',
    ],
  },
  {
    aliases: [
      'hotel',
      'hotelaria',
      'pousada',
      'turismo',
      'viagem',
      'agencia de viagem',
      'eventos',
    ],
    prefixes: ['55', '79', '8230'],
    keywords: ['hotel', 'alojamento', 'turismo', 'viagem', 'eventos', 'feiras'],
  },
  {
    aliases: [
      'rh',
      'recursos humanos',
      'recrutamento',
      'terceirizacao',
      'limpeza',
      'seguranca',
      'vigilancia',
      'portaria',
      'condominio',
      'facilities',
    ],
    prefixes: ['78', '80', '81', '6822'],
    keywords: [
      'mao-de-obra',
      'recrutamento',
      'limpeza',
      'vigilancia',
      'seguranca privada',
      'condominios',
    ],
  },
  {
    aliases: [
      'beleza',
      'salao',
      'barbearia',
      'cabeleireiro',
      'manicure',
      'cosmeticos',
      'academia',
      'fitness',
      'pilates',
      'esporte',
    ],
    prefixes: ['9602', '4772', '9313', '9319'],
    keywords: [
      'cabeleireiro',
      'beleza',
      'estetica',
      'cosmeticos',
      'condicionamento fisico',
      'esportiv',
    ],
  },
];

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function tokenize(value: string): string[] {
  return normalizeText(value)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Distância de Levenshtein com saída antecipada quando excede `maxDistance`. */
function levenshteinWithin(
  a: string,
  b: string,
  maxDistance: number,
): number {
  if (Math.abs(a.length - b.length) > maxDistance) {
    return maxDistance + 1;
  }

  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const curr = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost,
      );
      curr[j] = value;
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > maxDistance) {
      return maxDistance + 1;
    }
    prev = curr;
  }

  return prev[b.length];
}

function matchesGroup(
  group: CnaeTerminologyGroup,
  normalizedQuery: string,
  queryTokens: readonly string[],
): boolean {
  for (const rawAlias of group.aliases) {
    const alias = normalizeText(rawAlias);
    if (alias === normalizedQuery) return true;
    if (
      alias.length >= 3 &&
      normalizedQuery.length >= 3 &&
      alias.startsWith(normalizedQuery)
    ) {
      return true;
    }
    if (queryTokens.includes(alias)) return true;
    if (!alias.includes(' ')) {
      if (
        alias.length >= 3 &&
        queryTokens.some((tok) => tok.length >= 3 && alias.startsWith(tok))
      ) {
        return true;
      }
      if (alias.length >= 5) {
        const maxDist = alias.length >= 8 ? 2 : 1;
        if (
          queryTokens.some(
            (tok) =>
              tok.length >= 4 && levenshteinWithin(tok, alias, maxDist) <= maxDist,
          )
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Pesquisa e ranqueia CNAEs por código exato, prefixo, proximidade
 * terminológica (dicionário de aliases B2B), tokens da descrição e tolerância
 * leve a erros de digitação.
 */
export function searchCnaesSemantically(
  catalog: readonly CnpjApiCnaeItem[],
  query: string,
  limit = 60,
): CnpjApiCnaeItem[] {
  const safeLimit = Math.max(1, Math.min(limit, 200));
  const normalizedQuery = normalizeText(query);

  if (!normalizedQuery) {
    return [...catalog]
      .sort((a, b) => a.codigo.localeCompare(b.codigo))
      .slice(0, safeLimit);
  }

  const digitsOnly = normalizedQuery.replace(/\D/g, '');
  const isNumericQuery = digitsOnly.length > 0 && /^[\d.\-/]+$/.test(normalizedQuery);
  const queryTokens = tokenize(normalizedQuery);
  const matchedGroups = CNAE_TERMINOLOGY_GROUPS.filter((group) =>
    matchesGroup(group, normalizedQuery, queryTokens),
  );

  // Siglas curtas (<= 2 letras) que ativaram um grupo terminológico exigem
  // correspondência por palavra inteira na descrição para evitar ruídos como
  // "ti" -> "tintas" ou "artigos".
  const shortAliasTokens = new Set<string>();
  for (const group of matchedGroups) {
    for (const rawAlias of group.aliases) {
      const alias = normalizeText(rawAlias);
      if (alias.length <= 2 && queryTokens.includes(alias)) {
        shortAliasTokens.add(alias);
      }
    }
  }

  const scored: Array<{ item: CnpjApiCnaeItem; score: number }> = [];

  for (const item of catalog) {
    const codigo = item.codigo.trim();
    const descNormalized = normalizeText(item.descricao);
    const descTokens = tokenize(item.descricao);
    let score = 0;

    // 1. Código exato
    if (digitsOnly.length === 7 && codigo === digitsOnly) {
      score += 1000;
    } else if (digitsOnly.length >= 2 && codigo.startsWith(digitsOnly)) {
      // 2. Prefixo de código
      score += 800;
    }

    // 3. Match em grupos terminológicos
    let bestPrefixLen = 0;
    let matchedKeyword = false;
    for (const group of matchedGroups) {
      for (const prefix of group.prefixes) {
        if (codigo.startsWith(prefix) && prefix.length > bestPrefixLen) {
          bestPrefixLen = prefix.length;
        }
      }
      if (!matchedKeyword) {
        matchedKeyword = group.keywords.some((kw) =>
          descNormalized.includes(normalizeText(kw)),
        );
      }
    }
    if (bestPrefixLen > 0) {
      score += 650 + bestPrefixLen * 5;
    }
    if (matchedKeyword) {
      score += 300;
    }

    // 4. Match direto nos tokens da descrição (quando não for busca só numérica)
    if (!isNumericQuery) {
      for (const token of queryTokens) {
        if (descTokens.includes(token)) {
          score += 450;
          continue;
        }

        if (token.length <= 2 && shortAliasTokens.has(token)) {
          continue;
        }

        if (token.length >= 3) {
          if (descTokens.some((word) => word.startsWith(token))) {
            score += 300;
            continue;
          }
          if (descNormalized.includes(token)) {
            score += 180;
            continue;
          }
        }

        if (token.length >= 4) {
          const maxDist = token.length >= 7 ? 2 : 1;
          const fuzzyHit = descTokens.some(
            (word) =>
              word.length >= 4 &&
              levenshteinWithin(token, word, maxDist) <= maxDist,
          );
          if (fuzzyHit) {
            score += 120;
          }
        }
      }
    }

    if (score > 0) {
      scored.push({ item, score });
    }
  }

  return scored
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.item.codigo.localeCompare(b.item.codigo);
    })
    .slice(0, safeLimit)
    .map((entry) => entry.item);
}
