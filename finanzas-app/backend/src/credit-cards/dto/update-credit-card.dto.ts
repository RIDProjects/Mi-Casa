import { OmitType, PartialType } from '@nestjs/swagger';
import { CreateCreditCardDto } from './create-credit-card.dto';

export class UpdateCreditCardDto extends PartialType(OmitType(CreateCreditCardDto, ['id'] as const)) {}
