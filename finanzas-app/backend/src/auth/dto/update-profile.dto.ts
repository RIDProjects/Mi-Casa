import { IsOptional, IsString, Matches } from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';

export const normalizeCountry = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

export class UpdateProfileDto {
  @ApiPropertyOptional({ example: 'CU', description: 'País de residencia (ISO-2 mayúsculas)' })
  @IsOptional()
  @Transform(normalizeCountry)
  @IsString()
  @Matches(/^[A-Z]{2}$/, { message: 'country debe ser un código ISO-2 en mayúsculas' })
  country?: string;
}
