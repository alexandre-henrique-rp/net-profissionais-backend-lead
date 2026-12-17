import 'reflect-metadata';
import {
  BadRequestException,
  ValidationPipe,
  type ArgumentMetadata,
} from '@nestjs/common';
import { validationPipeOptions } from '../common/validation.js';
import { CancelInvoiceDto } from './dto/cancel-invoice.dto.js';
import {
  DefaultRateDto,
  GoalAmountDto,
  MarkPayoutDto,
  MonthQueryDto,
  UserRateDto,
} from './dto/commission.dto.js';
import { ListWonDealsDto } from './dto/list-won-deals.dto.js';
import { PayInvoiceDto } from './dto/pay-invoice.dto.js';
import { SaveDealInvoicesDto } from './dto/save-deal-invoices.dto.js';

/** Reproduz o `ValidationPipe` global (`transform` + `whitelist`). */
async function runValidationPipe(
  value: Record<string, unknown>,
  metatype: ArgumentMetadata['metatype'],
  type: ArgumentMetadata['type'] = 'body',
): Promise<unknown> {
  const pipe = new ValidationPipe(validationPipeOptions);
  return pipe.transform(value, { type, metatype });
}

async function expect400(
  value: Record<string, unknown>,
  metatype: ArgumentMetadata['metatype'],
  type: ArgumentMetadata['type'] = 'body',
): Promise<void> {
  const error = await runValidationPipe(value, metatype, type).then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(BadRequestException);
}

function installment(overrides: Record<string, unknown> = {}) {
  return {
    installment: 1,
    invoice_number: ' 1.270 ',
    issued_at: '2026-10-02',
    due_date: '2026-11-02',
    amount: 16000.5,
    ...overrides,
  };
}

describe('DTOs do Financeiro', () => {
  it('o lote de parcelas aceita o válido e recusa valor zero, três casas, NF vazia e data sem formato @spec:AC-483', async () => {
    const valid = (await runValidationPipe(
      {
        version: 3,
        invoices: [
          installment({ id: 'bbbbbbbb-0000-4000-8000-000000000002' }),
          installment({ installment: 2 }),
        ],
        notes: '  Boleto  ',
        extra: 'descartado',
      },
      SaveDealInvoicesDto,
    )) as SaveDealInvoicesDto & { extra?: string };

    expect(valid.invoices).toHaveLength(2);
    expect(valid.invoices[0].invoice_number).toBe('1.270');
    expect(valid.notes).toBe('Boleto');
    expect(valid.extra).toBeUndefined();

    await expect400(
      { version: 3, invoices: [installment({ amount: 0 })] },
      SaveDealInvoicesDto,
    );
    await expect400(
      { version: 3, invoices: [installment({ amount: 10.555 })] },
      SaveDealInvoicesDto,
    );
    await expect400(
      { version: 3, invoices: [installment({ invoice_number: '   ' })] },
      SaveDealInvoicesDto,
    );
    await expect400(
      { version: 3, invoices: [installment({ due_date: '02/11/2026' })] },
      SaveDealInvoicesDto,
    );
    await expect400({ invoices: [installment()] }, SaveDealInvoicesDto);
    await expect400(
      { version: 3, invoices: [installment({ id: 'x' })] },
      SaveDealInvoicesDto,
    );
  });

  it('pagamento e cancelamento validam data, valor e motivo @spec:AC-483', async () => {
    await expect(
      runValidationPipe(
        { paid_at: '2026-11-01', paid_amount: 16000 },
        PayInvoiceDto,
      ),
    ).resolves.toMatchObject({ paid_at: '2026-11-01', paid_amount: 16000 });
    await expect400({ paid_at: '2026-11-01', paid_amount: 0 }, PayInvoiceDto);
    await expect400({ paid_at: '1/11/2026', paid_amount: 10 }, PayInvoiceDto);

    await expect(
      runValidationPipe({ reason: ' NF errada ' }, CancelInvoiceDto),
    ).resolves.toEqual({
      reason: 'NF errada',
    });
    await expect400({ reason: '   ' }, CancelInvoiceDto);
  });

  it('percentuais de 0 a 100 com até duas casas; null volta ao padrão; sem rate é erro @spec:AC-487', async () => {
    await expect(
      runValidationPipe({ default_rate: 0 }, DefaultRateDto),
    ).resolves.toEqual({
      default_rate: 0,
    });
    await expect(
      runValidationPipe({ default_rate: 2.55 }, DefaultRateDto),
    ).resolves.toEqual({
      default_rate: 2.55,
    });
    await expect400({ default_rate: 101 }, DefaultRateDto);
    await expect400({ default_rate: 2.555 }, DefaultRateDto);
    await expect400({ default_rate: -1 }, DefaultRateDto);

    await expect(
      runValidationPipe({ rate: null }, UserRateDto),
    ).resolves.toEqual({ rate: null });
    await expect(runValidationPipe({ rate: 0 }, UserRateDto)).resolves.toEqual({
      rate: 0,
    });
    await expect400({ rate: 101 }, UserRateDto);
    await expect400({ rate: 2.555 }, UserRateDto);
    await expect400({}, UserRateDto);
  });

  it('metas, pagamento de comissão e o mês da query seguem o formato do contrato @spec:AC-487', async () => {
    await expect(
      runValidationPipe({ amount: null }, GoalAmountDto),
    ).resolves.toEqual({
      amount: null,
    });
    await expect(
      runValidationPipe({ amount: 500000 }, GoalAmountDto),
    ).resolves.toEqual({
      amount: 500000,
    });
    await expect400({ amount: 0 }, GoalAmountDto);
    await expect400({}, GoalAmountDto);

    await expect(
      runValidationPipe(
        { month: '2026-10', paid_at: '2026-11-05' },
        MarkPayoutDto,
      ),
    ).resolves.toEqual({ month: '2026-10', paid_at: '2026-11-05' });
    await expect400({ month: '2026-13', paid_at: '2026-11-05' }, MarkPayoutDto);

    await expect(
      runValidationPipe({ month: '2026-10' }, MonthQueryDto, 'query'),
    ).resolves.toEqual({
      month: '2026-10',
    });
    await expect400({}, MonthQueryDto, 'query');
  });

  it('a query da lista converte a paginação e aceita a aba ALL', async () => {
    const query = (await runValidationPipe(
      { status: 'ALL', page: '2', per_page: '1', month: '2026-10' },
      ListWonDealsDto,
      'query',
    )) as ListWonDealsDto;

    expect(query).toMatchObject({
      status: 'ALL',
      page: 2,
      per_page: 1,
      month: '2026-10',
    });
    await expect400({ status: 'PENDENTE' }, ListWonDealsDto, 'query');
    await expect400({ seller_id: 'nao-e-uuid' }, ListWonDealsDto, 'query');
  });
});
