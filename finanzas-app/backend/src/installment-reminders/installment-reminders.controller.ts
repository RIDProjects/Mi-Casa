import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Request,
  UseGuards,
  ForbiddenException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionGuard } from '../common/guards/permission.guard';
import { requireHouseId } from '../common/utils/resolve-house-id';
import { InstallmentRemindersService } from './installment-reminders.service';
import {
  assertCanActOnObligation,
  canViewAnyReminder,
} from './installment-reminders.permissions';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

@ApiTags('Recordatorios de pago')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('installment-reminders')
export class InstallmentRemindersController {
  constructor(private readonly remindersService: InstallmentRemindersService) {}

  @Get('pending')
  @ApiOperation({ summary: 'Recordatorios de pago pendientes de confirmar (S13)' })
  async findPending(@Request() req, @Query('month') month?: string) {
    if (!canViewAnyReminder(req.user)) {
      throw new ForbiddenException('No tienes permiso para esta acción');
    }
    const houseId = requireHouseId(req.user);
    return this.remindersService.findPending(houseId, MONTH_RE.test(month ?? '') ? month : undefined);
  }

  @Post(':id/confirm')
  @ApiOperation({ summary: 'Confirmar "lo pagué": registra el pago una sola vez por obligación y mes' })
  async confirm(@Param('id') id: string, @Request() req) {
    const houseId = requireHouseId(req.user);
    const obligationType = await this.remindersService.getObligationType(id, houseId);
    assertCanActOnObligation(req.user, obligationType, 'edit');
    return this.remindersService.confirm(id, houseId, req.user);
  }

  @Post(':id/dismiss')
  @ApiOperation({ summary: 'Descartar el recordatorio ("no lo pagué"): no cambia nada' })
  async dismiss(@Param('id') id: string, @Request() req) {
    const houseId = requireHouseId(req.user);
    const obligationType = await this.remindersService.getObligationType(id, houseId);
    assertCanActOnObligation(req.user, obligationType, 'edit');
    return this.remindersService.dismiss(id, houseId, req.user);
  }
}
