import { Controller, Get, Post, Param, Query, Request, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { requireHouseId } from '../common/utils/resolve-house-id';
import { InstallmentRemindersService } from './installment-reminders.service';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

@ApiTags('Recordatorios de pago')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('installment-reminders')
export class InstallmentRemindersController {
  constructor(private readonly remindersService: InstallmentRemindersService) {}

  @Get('pending')
  @ApiOperation({ summary: 'Recordatorios de pago pendientes de confirmar (S13)' })
  findPending(@Request() req, @Query('month') month?: string) {
    const houseId = requireHouseId(req.user);
    return this.remindersService.findPending(houseId, MONTH_RE.test(month ?? '') ? month : undefined);
  }

  @Post(':id/confirm')
  @ApiOperation({ summary: 'Confirmar "lo pagué": registra el pago una sola vez por obligación y mes' })
  confirm(@Param('id') id: string, @Request() req) {
    return this.remindersService.confirm(id, requireHouseId(req.user));
  }

  @Post(':id/dismiss')
  @ApiOperation({ summary: 'Descartar el recordatorio ("no lo pagué"): no cambia nada' })
  dismiss(@Param('id') id: string, @Request() req) {
    return this.remindersService.dismiss(id, requireHouseId(req.user));
  }
}
