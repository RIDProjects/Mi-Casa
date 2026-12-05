import { OmitType, PartialType } from '@nestjs/swagger';
import { AddExpenseDto } from './add-expense.dto';

export class UpdateExpenseDto extends PartialType(OmitType(AddExpenseDto, ['id'] as const)) {}
