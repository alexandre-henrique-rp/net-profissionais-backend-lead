import { ValidationPipe } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { UpdateLeadDto } from '../../lead-detail/dto/update-lead.dto.js';
import { CreateManualLeadDto } from '../../leads/dto/create-manual-lead.dto.js';
import { digitsOrNull, onlyDigits } from './digits.js';

const pipe = new ValidationPipe({ transform: true, whitelist: true });

describe('só dígitos (CEP, telefone, documento)', () => {
  it('onlyDigits tira ponto, traço, barra, parênteses e espaço', () => {
    expect(onlyDigits('33.456.789/0001-02')).toBe('33456789000102');
    expect(onlyDigits('(11) 98888-7777')).toBe('11988887777');
  });

  it('digitsOrNull devolve null para vazio ou sem dígitos', () => {
    expect(digitsOrNull(undefined)).toBeNull();
    expect(digitsOrNull(' - ')).toBeNull();
    expect(digitsOrNull('01310-100')).toBe('01310100');
  });

  it('PATCH /leads/:id grava CEP e telefone sem máscara @spec:AC-305', async () => {
    const dto = (await pipe.transform(
      {
        version: 1,
        lead: { postal_code: '01310-100' },
        contacts: [{ name: 'Ana', phone: '(11) 98888-7777' }],
      },
      { type: 'body', metatype: UpdateLeadDto },
    )) as UpdateLeadDto;

    expect(dto.lead?.postal_code).toBe('01310100');
    expect(dto.contacts?.[0].phone).toBe('11988887777');
  });

  it('cadastro manual grava CEP sem máscara @spec:AC-305', async () => {
    const dto = (await pipe.transform(
      {
        person_type: 'PJ',
        company_name: 'Solar',
        cnpj: '33.456.789/0001-02',
        postal_code: '30130-110',
        contacts: [{ name: 'Ana', phone: '(31) 98888-7777' }],
      },
      { type: 'body', metatype: CreateManualLeadDto },
    )) as CreateManualLeadDto;

    expect(dto.postal_code).toBe('30130110');
    expect(dto.contacts?.[0].phone).toBe('31988887777');
  });
});
