/**
 * Nome de exibição do lead nas listas do Dashboard.
 *
 * Pessoa jurídica: razão social, senão fantasia (a mesma ordem do card e da
 * gaveta). Pessoa física (CPF) não tem
 * nenhum dos dois, então mostra o nome do contato principal.
 */
export interface LeadNameSource {
  personType?: string | null;
  companyName: string | null;
  tradeName: string | null;
  /** Contato principal **do tenant** (já filtrado por quem consulta). */
  contacts?: ReadonlyArray<{ name: string }>;
}

function text(value: string | null | undefined): string | null {
  const trimmed = value?.trim();

  return trimmed ? trimmed : null;
}

export function leadDisplayName(lead: LeadNameSource): string | null {
  const contact = text(lead.contacts?.[0]?.name);
  const empresa = text(lead.companyName) ?? text(lead.tradeName);

  return lead.personType === 'PF' ? (contact ?? empresa) : (empresa ?? contact);
}

/** Seleção Prisma do contato principal do tenant (para `leadDisplayName`). */
export function principalContactSelect(tenantId: string) {
  return {
    where: { tenantId },
    orderBy: [
      { isPrimary: 'desc' as const },
      { isDecisionMaker: 'desc' as const },
      { createdAt: 'asc' as const },
    ],
    take: 1,
    select: { name: true },
  };
}
