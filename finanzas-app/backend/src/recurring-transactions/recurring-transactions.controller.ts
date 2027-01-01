import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { RecurringTransactionsService } from './recurring-transactions.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { requireHouseId } from '../common/utils/resolve-house-id';
import { currentMonthInAppTimezone } from '../common/dates';
import { CreateRecurringTransactionDto } from './dto/create-recurring-transaction.dto';
import { UpdateRecurringTransactionDto } from './dto/update-recurring-transaction.dto';
import { User } from '../database/entities/user.entity';
import { Request as ExpressRequest } from 'express';

interface AuthRequest extends ExpressRequest {
  user: User;
}

@ApiTags('Transacciones Recurrentes')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('recurring-transactions')
export class RecurringTransactionsController {
  constructor(private readonly service: RecurringTransactionsService) {}

  @Get()
  findAll(@Request() req: AuthRequest) {
    return this.service.findByHouse(requireHouseId(req.user));
  }

  @Post()
  create(@Body() dto: CreateRecurringTransactionDto, @Request() req: AuthRequest) {
    return this.service.create(dto, requireHouseId(req.user));
  }

  @Put(':id')
  update(@Param('id') id: string, @Body() dto: UpdateRecurringTransactionDto, @Request() req: AuthRequest) {
    return this.service.update(id, requireHouseId(req.user), dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Request() req: AuthRequest) {
    return this.service.remove(id, requireHouseId(req.user));
  }

  @Post('generate')
  @ApiQuery({ name: 'year', required: false, type: Number })
  @ApiQuery({ name: 'month', required: false, type: Number })
  generateForMonth(
    @Request() req: AuthRequest,
    @Query('year') year?: string,
    @Query('month') month?: string,
  ) {
    // Default month is the app timezone month (America/Havana), not the server clock.
    const [appYear, appMonth] = currentMonthInAppTimezone().split('-').map(Number);
    return this.service.generateForMonth(
      requireHouseId(req.user),
      parseInt(year) || appYear,
      parseInt(month) || appMonth,
    );
  }
}
