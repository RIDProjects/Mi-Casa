import { IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class CreateDebtPaymentDto {
  @Type(() => Number) @IsNumber() @Min(0.01) @Max(9999999999.99) amount: number;

  @IsOptional() @IsString() @MaxLength(200) note?: string;
}
