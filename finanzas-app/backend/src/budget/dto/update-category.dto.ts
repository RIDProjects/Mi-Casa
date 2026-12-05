import { OmitType, PartialType } from '@nestjs/swagger';
import { AddCategoryDto } from './add-category.dto';

export class UpdateCategoryDto extends PartialType(OmitType(AddCategoryDto, ['id'] as const)) {}
