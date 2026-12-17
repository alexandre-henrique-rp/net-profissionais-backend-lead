import { PeriodQueryDto } from '../../dashboard/dto/period-query.dto.js';

/**
 * Query de `GET /dashboard/finance`: o mesmo `period`/`start_date`/`end_date`
 * dos outros dashboards (ASM-182). Sem canal de aquisição — o painel do
 * Financeiro não tem esse filtro.
 */
export class FinanceDashboardQueryDto extends PeriodQueryDto {}
