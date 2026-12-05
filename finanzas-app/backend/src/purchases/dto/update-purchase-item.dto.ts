import { OmitType, PartialType } from '@nestjs/swagger';
import { CreatePurchaseItemDto } from './create-purchase-item.dto';

export class UpdatePurchaseItemDto extends PartialType(OmitType(CreatePurchaseItemDto, ['id'] as const)) {}
