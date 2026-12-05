import { OmitType, PartialType } from '@nestjs/swagger';
import { AddIncomeDto } from './add-income.dto';

export class UpdateIncomeDto extends PartialType(OmitType(AddIncomeDto, ['id'] as const)) {}
