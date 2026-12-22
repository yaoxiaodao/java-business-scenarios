package com.jbs.auth;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Delete;

@Mapper
public interface AuthTokenMapper extends BaseMapper<AuthToken> {
    @Delete("DELETE FROM auth_token WHERE user_id = #{userId}")
    int deleteByUserId(@Param("userId") Long userId);
}
