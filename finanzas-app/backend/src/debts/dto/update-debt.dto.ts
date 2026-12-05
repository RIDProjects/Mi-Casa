import { OmitType, PartialType } from '@nestjs/swagger';
import { CreateDebtDto } from './create-debt.dto';

export class UpdateDebtDto extends PartialType(OmitType(CreateDebtDto, ['id'] as const)) {}
